import type {
  AccentKey,
  CalMetaEntry,
  DarkPreset,
  IcsEvent,
  IcsFeed,
  MeetingBrief,
  PriorityLevel,
  Step,
  StepColor,
  Task,
  TaskStatus,
  ThemeConfig,
  ThemeMode,
  TrackerData,
  Workstream,
} from '../types/tracker';
import { pickCalMetaDefaults, TRACKER_CAL_KEY } from '../utils/colors';
import { requireSupabase } from './supabase';
import {
  DEFAULT_THEME,
  EMPTY_TRACKER_DATA,
  fetchBundledSeedData,
  hydrateTrackerData,
  saveLocalCache,
} from './storage';

const CHUNK_SIZE = 200;
const WORKSPACE_CACHE_PREFIX = 'wt_supa_workspace_v1_';
const WORKSPACE_DIRTY_PREFIX = 'wt_supa_workspace_dirty_v1_';

const VALID_MODES = new Set<ThemeMode>(['light', 'dark', 'system']);
const VALID_PRESETS = new Set<DarkPreset>(['midnight', 'obsidian', 'nordic', 'espresso']);
const VALID_ACCENTS = new Set<AccentKey>([
  'indigo',
  'violet',
  'ocean',
  'emerald',
  'rose',
  'amber',
]);
const VALID_PRIORITIES = new Set<PriorityLevel>(['critical', 'high', 'medium', 'low']);
const VALID_STATUSES = new Set<TaskStatus>(['not-started', 'in-progress', 'done']);
const VALID_STEP_COLORS = new Set<Exclude<StepColor, null>>([
  'red',
  'orange',
  'amber',
  'lime',
  'green',
  'teal',
  'blue',
  'violet',
  'pink',
]);

export interface CloudWorkspaceSnapshot {
  metaExists: boolean;
  version: string;
  calMeta: Record<string, CalMetaEntry>;
  icsFeeds: IcsFeed[];
  themeCfg: ThemeConfig;
  lastAutoSync: number | null;
  workstreams: Workstream[];
  meetingBriefs: Record<string, MeetingBrief>;
  icsEvents: IcsEvent[];
  selectedExpenseMonth: string | null;
}

export interface CloudSyncBaseline {
  metaStr: string;
  workstreams: Map<string, string>;
  tasks: Map<string, string>;
  taskSteps: Map<string, string>;
  calendarEvents: Map<string, string>;
  briefs: Map<string, string>;
}

export interface LegacyClaimResult {
  claimed: boolean;
  reason?: string;
  workstreams?: number;
  expenses?: number;
}

function clampStr(val: unknown, maxLen: number, fallback = ''): string {
  const s = typeof val === 'string' ? val : fallback;
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function asNullableInt(val: unknown): number | null {
  return typeof val === 'number' && Number.isFinite(val) ? Math.round(val) : null;
}

function normalizeThemeCfg(cfg: Partial<ThemeConfig> | undefined): ThemeConfig {
  const mode = cfg?.mode && VALID_MODES.has(cfg.mode) ? cfg.mode : DEFAULT_THEME.mode;
  const darkPreset =
    cfg?.darkPreset && VALID_PRESETS.has(cfg.darkPreset)
      ? cfg.darkPreset
      : DEFAULT_THEME.darkPreset;
  const accent =
    cfg?.accent && VALID_ACCENTS.has(cfg.accent) ? cfg.accent : DEFAULT_THEME.accent;
  return { mode, darkPreset, accent };
}

function decodeCalMeta(
  raw: Record<string, CalMetaEntry> | undefined,
  accent: AccentKey
): Record<string, CalMetaEntry> {
  const out: Record<string, CalMetaEntry> = {};
  for (const [k, v] of Object.entries(raw || {})) {
    if (!k) continue;
    const key = k === 'tracker_builtin' ? TRACKER_CAL_KEY : clampStr(k, 120);
    out[key] = {
      colorKey: clampStr(v?.colorKey, 32, 'coral'),
      enabled: v?.enabled !== false,
    };
  }
  if (!out[TRACKER_CAL_KEY]) {
    out[TRACKER_CAL_KEY] = pickCalMetaDefaults(out, TRACKER_CAL_KEY, accent);
  }
  return out;
}

function normalizeIcsFeeds(raw: IcsFeed[] | undefined): IcsFeed[] {
  const list = Array.isArray(raw) ? raw.slice(0, 100) : [];
  if (!list.length) {
    return [{ id: 'default-row', name: '', url: '', enabled: true }];
  }
  return list.map((f, idx) => ({
    id: clampStr(f?.id, 128) || `feed_${idx}`,
    name: clampStr(f?.name, 120),
    ...(f?.customName !== undefined ? { customName: clampStr(f.customName, 120) } : {}),
    url: clampStr(f?.url, 2048),
    ...(f?.syncedSource !== undefined ? { syncedSource: clampStr(f.syncedSource, 120) } : {}),
    enabled: f?.enabled !== false,
  }));
}

function buildMetaPayload(data: TrackerData) {
  const themeCfg = normalizeThemeCfg(data.themeCfg);
  const calMeta = decodeCalMeta(data.calMeta, themeCfg.accent);
  const icsFeeds = normalizeIcsFeeds(data.icsFeeds);
  const version = clampStr(data.version, 32, 'wt_v14') || 'wt_v14';
  const lastAutoSync = asNullableInt(data.lastAutoSync);
  return {
    version,
    wsIdx: Math.max(0, Math.round(data.wsIdx || 0)),
    taskIdx: Math.max(0, Math.round(data.taskIdx || 0)),
    calMeta,
    icsFeeds,
    themeCfg,
    lastAutoSync,
  };
}

interface FlattenedWorkspaceRows {
  workstreams: Map<string, Record<string, unknown>>;
  tasks: Map<string, Record<string, unknown>>;
  taskSteps: Map<string, Record<string, unknown>>;
  calendarEvents: Map<string, Record<string, unknown>>;
  briefs: Map<string, Record<string, unknown>>;
}

function buildFlattenedRows(
  userId: string,
  data: TrackerData,
  updatedIso: string
): FlattenedWorkspaceRows {
  const workstreams = new Map<string, Record<string, unknown>>();
  const tasks = new Map<string, Record<string, unknown>>();
  const taskSteps = new Map<string, Record<string, unknown>>();
  const calendarEvents = new Map<string, Record<string, unknown>>();
  const briefs = new Map<string, Record<string, unknown>>();

  (data.workstreams || []).slice(0, 500).forEach((ws, wsOrder) => {
    const wsId = clampStr(ws.id, 128).trim();
    if (!wsId || workstreams.has(wsId)) return;
    const priority: PriorityLevel = VALID_PRIORITIES.has(ws.priority) ? ws.priority : 'medium';
    workstreams.set(wsId, {
      user_id: userId,
      id: wsId,
      name: clampStr(ws.name, 200, 'Untitled Workstream') || 'Untitled Workstream',
      deadline: ws.deadline ? clampStr(ws.deadline, 32) : null,
      priority,
      prog_override:
        typeof ws.progOverride === 'number' && Number.isFinite(ws.progOverride)
          ? Math.min(100, Math.max(0, Math.round(ws.progOverride)))
          : null,
      remarks: clampStr(ws.remarks, 10000),
      archived: !!ws.archived,
      sort_order: wsOrder,
      created_at: asNullableInt(ws.createdAt),
      updated_at: asNullableInt(ws.updatedAt),
    });

    (ws.tasks || []).slice(0, 2000).forEach((task, taskOrder) => {
      const taskId = clampStr(task.id, 128).trim();
      if (!taskId || tasks.has(taskId)) return;
      const status: TaskStatus = VALID_STATUSES.has(task.status) ? task.status : 'not-started';
      tasks.set(taskId, {
        user_id: userId,
        id: taskId,
        workstream_id: wsId,
        title: clampStr(task.title, 300, 'Untitled Task') || 'Untitled Task',
        due: task.due ? clampStr(task.due, 32) : null,
        status,
        notes: clampStr(task.notes, 20000),
        completed_open: !!task.completedOpen,
        sort_order: taskOrder,
        created_at: asNullableInt(task.createdAt),
        updated_at: asNullableInt(task.updatedAt),
      });

      (task.steps || []).slice(0, 2000).forEach((step, stepOrder) => {
        const stepId = clampStr(step.id, 128).trim();
        if (!stepId || taskSteps.has(stepId)) return;
        const color: StepColor =
          step.color && VALID_STEP_COLORS.has(step.color) ? step.color : null;
        taskSteps.set(stepId, {
          user_id: userId,
          id: stepId,
          task_id: taskId,
          workstream_id: wsId,
          title: clampStr(step.title, 300, 'Untitled Step') || 'Untitled Step',
          notes: clampStr(step.notes, 20000),
          color,
          done: !!step.done,
          current_step: !!step.current,
          reminder: !!step.reminder,
          reminder_date: step.reminderDate ? clampStr(step.reminderDate, 32) : null,
          sort_order: stepOrder,
          created_at: asNullableInt(step.createdAt),
          updated_at: asNullableInt(step.updatedAt),
        });
      });
    });
  });

  (data.icsEvents || []).slice(0, 10000).forEach((ev) => {
    const id = clampStr(ev?.id, 256).trim();
    const date = clampStr(ev?.date, 32).trim();
    if (!id || !date || calendarEvents.has(id)) return;
    calendarEvents.set(id, {
      user_id: userId,
      id,
      uid: ev.uid ? clampStr(ev.uid, 256) : null,
      title: clampStr(ev.title, 300, 'Untitled Event') || 'Untitled Event',
      event_date: date,
      end_date: ev.endDate ? clampStr(ev.endDate, 32) : null,
      span_days: asNullableInt(ev.spanDays),
      start_time: ev.time ? clampStr(ev.time, 32) : null,
      end_time: ev.endTime ? clampStr(ev.endTime, 32) : null,
      all_day: !!ev.allDay,
      location: clampStr(ev.location, 500),
      description: clampStr(ev.description, 20000),
      source: clampStr(ev.source, 200),
      rrule: ev.rrule ? clampStr(ev.rrule, 1000) : null,
      exdates: Array.isArray(ev.exdates) ? ev.exdates : [],
      rdates: Array.isArray(ev.rdates) ? ev.rdates : [],
      updated_at: updatedIso,
    });
  });

  Object.entries(data.meetingBriefs || {})
    .slice(0, 5000)
    .forEach(([rawKey, brief]) => {
      const prepKey = clampStr(rawKey, 512).trim();
      if (!prepKey || briefs.has(prepKey)) return;
      briefs.set(prepKey, {
        user_id: userId,
        prep_key: prepKey,
        title: clampStr(brief?.title, 300),
        date_str: clampStr(brief?.dateStr, 32),
        time_str: clampStr(brief?.timeStr, 120),
        cal_label: clampStr(brief?.calLabel, 120),
        text: clampStr(brief?.text, 50000),
        updated_at: asNullableInt(brief?.updatedAt) ?? Date.now(),
      });
    });

  return { workstreams, tasks, taskSteps, calendarEvents, briefs };
}

function stableRowSignature(row: Record<string, unknown>, omitKeys: string[] = []): string {
  if (!omitKeys.length) return JSON.stringify(row);
  const copy = { ...row };
  for (const k of omitKeys) delete copy[k];
  return JSON.stringify(copy);
}

export function createSyncBaseline(data: TrackerData, userId = ''): CloudSyncBaseline {
  const metaStr = JSON.stringify(buildMetaPayload(data));
  const flat = buildFlattenedRows(userId, data, '');

  const workstreams = new Map<string, string>();
  flat.workstreams.forEach((r, k) => workstreams.set(k, stableRowSignature(r)));

  const tasks = new Map<string, string>();
  flat.tasks.forEach((r, k) => tasks.set(k, stableRowSignature(r)));

  const taskSteps = new Map<string, string>();
  flat.taskSteps.forEach((r, k) => taskSteps.set(k, stableRowSignature(r)));

  const calendarEvents = new Map<string, string>();
  flat.calendarEvents.forEach((r, k) =>
    calendarEvents.set(k, stableRowSignature(r, ['updated_at']))
  );

  const briefs = new Map<string, string>();
  flat.briefs.forEach((r, k) => briefs.set(k, stableRowSignature(r)));

  return { metaStr, workstreams, tasks, taskSteps, calendarEvents, briefs };
}

export function loadLocalWorkspaceCache(userId: string): {
  data: TrackerData | null;
  dirty: boolean;
} {
  try {
    const dirty = localStorage.getItem(`${WORKSPACE_DIRTY_PREFIX}${userId}`) === '1';
    const raw = localStorage.getItem(`${WORKSPACE_CACHE_PREFIX}${userId}`);
    if (!raw) return { data: null, dirty: false };
    const parsed = JSON.parse(raw) as Partial<TrackerData>;
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.workstreams)) {
      return { data: null, dirty: false };
    }
    return { data: hydrateTrackerData(parsed), dirty };
  } catch {
    return { data: null, dirty: false };
  }
}

export function saveLocalWorkspaceCache(
  userId: string,
  data: TrackerData,
  dirty: boolean
): void {
  try {
    localStorage.setItem(`${WORKSPACE_CACHE_PREFIX}${userId}`, JSON.stringify(data));
    if (dirty) {
      localStorage.setItem(`${WORKSPACE_DIRTY_PREFIX}${userId}`, '1');
    } else {
      localStorage.removeItem(`${WORKSPACE_DIRTY_PREFIX}${userId}`);
    }
  } catch {
    // ignore quota errors
  }
  void saveLocalCache(data);
}

export function markWorkspaceCacheSynced(userId: string): void {
  try {
    localStorage.removeItem(`${WORKSPACE_DIRTY_PREFIX}${userId}`);
  } catch {
    // ignore
  }
}

export async function claimLegacyWorkspaceIfNeeded(): Promise<LegacyClaimResult> {
  const client = requireSupabase();
  const { data, error } = await client.rpc('claim_legacy_workspace');
  if (error) {
    throw new Error(error.message || 'Unable to check legacy workspace migration.');
  }
  if (data && typeof data === 'object') {
    const obj = data as Record<string, unknown>;
    return {
      claimed: Boolean(obj.claimed),
      reason: typeof obj.reason === 'string' ? obj.reason : undefined,
      workstreams: typeof obj.workstreams === 'number' ? obj.workstreams : undefined,
      expenses: typeof obj.expenses === 'number' ? obj.expenses : undefined,
    };
  }
  return { claimed: false };
}

async function fetchAllRows<T>(
  table: string,
  userId: string,
  orderCol?: string
): Promise<T[]> {
  const client = requireSupabase();
  const pageSize = 1000;
  const rows: T[] = [];
  for (let from = 0; ; from += pageSize) {
    let q = client.from(table).select('*').eq('user_id', userId);
    if (orderCol) {
      q = q.order(orderCol, { ascending: true });
    }
    const { data, error } = await q.range(from, from + pageSize - 1);
    if (error) {
      throw new Error(`Unable to load ${table}: ${error.message}`);
    }
    const batch = (data || []) as T[];
    rows.push(...batch);
    if (batch.length < pageSize) break;
  }
  return rows;
}

export async function fetchCloudWorkspace(userId: string): Promise<CloudWorkspaceSnapshot> {
  const client = requireSupabase();
  const { data: metaRow, error: metaErr } = await client
    .from('user_workspaces')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();

  if (metaErr) {
    throw new Error(`Unable to check cloud workspace: ${metaErr.message}`);
  }

  if (!metaRow) {
    return {
      metaExists: false,
      version: 'wt_v14',
      calMeta: { [TRACKER_CAL_KEY]: { colorKey: 'coral', enabled: true } },
      icsFeeds: [{ id: 'default-row', name: '', url: '', enabled: true }],
      themeCfg: DEFAULT_THEME,
      lastAutoSync: null,
      workstreams: [],
      meetingBriefs: {},
      icsEvents: [],
      selectedExpenseMonth: null,
    };
  }

  const [wsRows, taskRows, stepRows, eventRows, briefRows] = await Promise.all([
    fetchAllRows<Record<string, unknown>>('workstreams', userId, 'sort_order'),
    fetchAllRows<Record<string, unknown>>('tasks', userId, 'sort_order'),
    fetchAllRows<Record<string, unknown>>('task_steps', userId, 'sort_order'),
    fetchAllRows<Record<string, unknown>>('calendar_events', userId, 'event_date'),
    fetchAllRows<Record<string, unknown>>('meeting_briefs', userId),
  ]);

  const stepsByTask = new Map<string, Step[]>();
  for (const r of stepRows) {
    const taskId = String(r.task_id || '');
    if (!taskId) continue;
    const rawColor = typeof r.color === 'string' ? (r.color as Exclude<StepColor, null>) : null;
    const step: Step = {
      id: String(r.id),
      title: typeof r.title === 'string' ? r.title : 'Untitled Step',
      notes: typeof r.notes === 'string' ? r.notes : '',
      color: rawColor && VALID_STEP_COLORS.has(rawColor) ? rawColor : null,
      done: !!r.done,
      current: !!r.current_step,
      reminder: !!r.reminder,
      reminderDate: typeof r.reminder_date === 'string' ? r.reminder_date : null,
      createdAt: typeof r.created_at === 'number' ? r.created_at : undefined,
      updatedAt: typeof r.updated_at === 'number' ? r.updated_at : undefined,
    };
    const arr = stepsByTask.get(taskId);
    if (arr) arr.push(step);
    else stepsByTask.set(taskId, [step]);
  }

  const tasksByWs = new Map<string, Task[]>();
  for (const r of taskRows) {
    const wsId = String(r.workstream_id || '');
    const taskId = String(r.id || '');
    if (!wsId || !taskId) continue;
    const rawStatus = typeof r.status === 'string' ? (r.status as TaskStatus) : 'not-started';
    const task: Task = {
      id: taskId,
      title: typeof r.title === 'string' ? r.title : 'Untitled Task',
      due: typeof r.due === 'string' ? r.due : '',
      status: VALID_STATUSES.has(rawStatus) ? rawStatus : 'not-started',
      notes: typeof r.notes === 'string' ? r.notes : '',
      completedOpen: !!r.completed_open,
      steps: stepsByTask.get(taskId) || [],
      createdAt: typeof r.created_at === 'number' ? r.created_at : undefined,
      updatedAt: typeof r.updated_at === 'number' ? r.updated_at : undefined,
    };
    const arr = tasksByWs.get(wsId);
    if (arr) arr.push(task);
    else tasksByWs.set(wsId, [task]);
  }

  const workstreams: Workstream[] = wsRows.map((r) => {
    const wsId = String(r.id);
    const rawPrio = typeof r.priority === 'string' ? (r.priority as PriorityLevel) : 'medium';
    return {
      id: wsId,
      name: typeof r.name === 'string' ? r.name : 'Untitled Workstream',
      deadline: typeof r.deadline === 'string' ? r.deadline : '',
      priority: VALID_PRIORITIES.has(rawPrio) ? rawPrio : 'medium',
      progOverride: typeof r.prog_override === 'number' ? r.prog_override : null,
      remarks: typeof r.remarks === 'string' ? r.remarks : '',
      archived: !!r.archived,
      tasks: tasksByWs.get(wsId) || [],
      createdAt: typeof r.created_at === 'number' ? r.created_at : undefined,
      updatedAt: typeof r.updated_at === 'number' ? r.updated_at : undefined,
    };
  });

  const icsEvents: IcsEvent[] = eventRows.map((r) => ({
    id: String(r.id),
    uid: typeof r.uid === 'string' ? r.uid : String(r.id),
    title: typeof r.title === 'string' ? r.title : 'Untitled Event',
    date: typeof r.event_date === 'string' ? r.event_date : '',
    endDate: typeof r.end_date === 'string' ? r.end_date : null,
    spanDays: typeof r.span_days === 'number' ? r.span_days : undefined,
    time: typeof r.start_time === 'string' ? r.start_time : null,
    endTime: typeof r.end_time === 'string' ? r.end_time : null,
    allDay: !!r.all_day,
    location: typeof r.location === 'string' ? r.location : '',
    description: typeof r.description === 'string' ? r.description : '',
    source: typeof r.source === 'string' ? r.source : '',
    rrule: typeof r.rrule === 'string' ? r.rrule : null,
    exdates: Array.isArray(r.exdates) ? (r.exdates as string[]) : [],
    rdates: Array.isArray(r.rdates) ? (r.rdates as string[]) : [],
  }));

  const meetingBriefs: Record<string, MeetingBrief> = {};
  for (const r of briefRows) {
    const prepKey = typeof r.prep_key === 'string' ? r.prep_key : '';
    if (!prepKey) continue;
    meetingBriefs[prepKey] = {
      title: typeof r.title === 'string' ? r.title : '',
      dateStr: typeof r.date_str === 'string' ? r.date_str : '',
      timeStr: typeof r.time_str === 'string' ? r.time_str : '',
      calLabel: typeof r.cal_label === 'string' ? r.cal_label : '',
      text: typeof r.text === 'string' ? r.text : '',
      updatedAt: typeof r.updated_at === 'number' ? r.updated_at : Date.now(),
    };
  }

  const themeCfg = normalizeThemeCfg(metaRow.theme_cfg as Partial<ThemeConfig>);
  return {
    metaExists: true,
    version: typeof metaRow.version === 'string' ? metaRow.version : 'wt_v14',
    calMeta: decodeCalMeta(metaRow.cal_meta as Record<string, CalMetaEntry>, themeCfg.accent),
    icsFeeds: normalizeIcsFeeds(metaRow.ics_feeds as IcsFeed[]),
    themeCfg,
    lastAutoSync: typeof metaRow.last_auto_sync === 'number' ? metaRow.last_auto_sync : null,
    workstreams,
    meetingBriefs,
    icsEvents,
    selectedExpenseMonth:
      typeof metaRow.selected_expense_month === 'string'
        ? metaRow.selected_expense_month
        : null,
  };
}

export async function loadExistingSeedOrLocalData(): Promise<TrackerData> {
  try {
    if (typeof indexedDB !== 'undefined') {
      const idbData = await new Promise<Partial<TrackerData> | null>((resolve) => {
        const req = indexedDB.open('work_tracker_app_db', 1);
        req.onsuccess = () => {
          try {
            if (!req.result.objectStoreNames.contains('state')) {
              resolve(null);
              return;
            }
            const tx = req.result.transaction('state', 'readonly');
            const g = tx.objectStore('state').get('tracker_data_v1');
            g.onsuccess = () => resolve((g.result as Partial<TrackerData>) || null);
            g.onerror = () => resolve(null);
          } catch {
            resolve(null);
          }
        };
        req.onerror = () => resolve(null);
      });
      if (idbData && Array.isArray(idbData.workstreams) && idbData.workstreams.length > 0) {
        return hydrateTrackerData(idbData);
      }
    }
  } catch {
    // ignore
  }

  try {
    return await fetchBundledSeedData();
  } catch {
    return EMPTY_TRACKER_DATA;
  }
}

async function upsertInChunks(
  table: string,
  onConflict: string,
  rows: Record<string, unknown>[]
): Promise<void> {
  if (!rows.length) return;
  const client = requireSupabase();
  for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
    const chunk = rows.slice(i, i + CHUNK_SIZE);
    const { error } = await client.from(table).upsert(chunk, { onConflict });
    if (error) {
      throw new Error(`Failed saving ${table}: ${error.message}`);
    }
  }
}

async function deleteByIdsInChunks(
  table: string,
  userId: string,
  idColumn: string,
  ids: string[]
): Promise<void> {
  if (!ids.length) return;
  const client = requireSupabase();
  for (let i = 0; i < ids.length; i += CHUNK_SIZE) {
    const chunk = ids.slice(i, i + CHUNK_SIZE);
    const { error } = await client
      .from(table)
      .delete()
      .eq('user_id', userId)
      .in(idColumn, chunk);
    if (error) {
      throw new Error(`Failed removing rows from ${table}: ${error.message}`);
    }
  }
}

export async function initializeCloudWorkspace(
  userId: string,
  userEmail: string | null | undefined,
  initialData: TrackerData,
  replaceExisting = false,
  selectedExpenseMonth?: string | null
): Promise<CloudSyncBaseline> {
  const client = requireSupabase();
  const nowIso = new Date().toISOString();
  const cleanEmail = userEmail ? userEmail.trim().toLowerCase() : null;
  const metaPayload = buildMetaPayload(initialData);
  const flat = buildFlattenedRows(userId, initialData, nowIso);

  if (replaceExisting) {
    const [exWs, exTasks, exSteps, exEvents, exBriefs] = await Promise.all([
      client.from('workstreams').select('id').eq('user_id', userId),
      client.from('tasks').select('id').eq('user_id', userId),
      client.from('task_steps').select('id').eq('user_id', userId),
      client.from('calendar_events').select('id').eq('user_id', userId),
      client.from('meeting_briefs').select('prep_key').eq('user_id', userId),
    ]);

    const staleWs = (exWs.data || [])
      .map((r) => String(r.id))
      .filter((id) => !flat.workstreams.has(id));
    const staleTasks = (exTasks.data || [])
      .map((r) => String(r.id))
      .filter((id) => !flat.tasks.has(id));
    const staleSteps = (exSteps.data || [])
      .map((r) => String(r.id))
      .filter((id) => !flat.taskSteps.has(id));
    const staleEvents = (exEvents.data || [])
      .map((r) => String(r.id))
      .filter((id) => !flat.calendarEvents.has(id));
    const staleBriefs = (exBriefs.data || [])
      .map((r) => String(r.prep_key))
      .filter((k) => !flat.briefs.has(k));

    await Promise.all([
      deleteByIdsInChunks('task_steps', userId, 'id', staleSteps),
      deleteByIdsInChunks('tasks', userId, 'id', staleTasks),
      deleteByIdsInChunks('workstreams', userId, 'id', staleWs),
      deleteByIdsInChunks('calendar_events', userId, 'id', staleEvents),
      deleteByIdsInChunks('meeting_briefs', userId, 'prep_key', staleBriefs),
    ]);
  }

  await Promise.all([
    upsertInChunks('workstreams', 'user_id,id', Array.from(flat.workstreams.values())),
    upsertInChunks('tasks', 'user_id,id', Array.from(flat.tasks.values())),
    upsertInChunks('task_steps', 'user_id,id', Array.from(flat.taskSteps.values())),
    upsertInChunks(
      'calendar_events',
      'user_id,id',
      Array.from(flat.calendarEvents.values())
    ),
    upsertInChunks('meeting_briefs', 'user_id,prep_key', Array.from(flat.briefs.values())),
  ]);

  const workspaceRow: Record<string, unknown> = {
    user_id: userId,
    owner_email: cleanEmail,
    version: metaPayload.version,
    ws_idx: metaPayload.wsIdx,
    task_idx: metaPayload.taskIdx,
    cal_meta: metaPayload.calMeta,
    ics_feeds: metaPayload.icsFeeds,
    theme_cfg: metaPayload.themeCfg,
    last_auto_sync: metaPayload.lastAutoSync,
    updated_at: nowIso,
  };
  if (selectedExpenseMonth !== undefined) {
    workspaceRow.selected_expense_month = selectedExpenseMonth;
  }

  const { error: wsErr } = await client
    .from('user_workspaces')
    .upsert(workspaceRow, { onConflict: 'user_id' });
  if (wsErr) {
    throw new Error(`Failed saving workspace settings: ${wsErr.message}`);
  }

  saveLocalWorkspaceCache(userId, initialData, false);
  return createSyncBaseline(initialData, userId);
}

export async function syncWorkspaceDiffToCloud(
  userId: string,
  userEmail: string | null | undefined,
  baseline: CloudSyncBaseline,
  data: TrackerData
): Promise<CloudSyncBaseline> {
  const client = requireSupabase();
  const nowIso = new Date().toISOString();
  const cleanEmail = userEmail ? userEmail.trim().toLowerCase() : null;

  const nextBaseline: CloudSyncBaseline = {
    metaStr: baseline.metaStr,
    workstreams: new Map(baseline.workstreams),
    tasks: new Map(baseline.tasks),
    taskSteps: new Map(baseline.taskSteps),
    calendarEvents: new Map(baseline.calendarEvents),
    briefs: new Map(baseline.briefs),
  };

  // 1. Workspace metadata diff
  const metaPayload = buildMetaPayload(data);
  const nextMetaStr = JSON.stringify(metaPayload);
  if (nextMetaStr !== baseline.metaStr) {
    const { error } = await client
      .from('user_workspaces')
      .upsert(
        {
          user_id: userId,
          owner_email: cleanEmail,
          version: metaPayload.version,
          ws_idx: metaPayload.wsIdx,
          task_idx: metaPayload.taskIdx,
          cal_meta: metaPayload.calMeta,
          ics_feeds: metaPayload.icsFeeds,
          theme_cfg: metaPayload.themeCfg,
          last_auto_sync: metaPayload.lastAutoSync,
          updated_at: nowIso,
        },
        { onConflict: 'user_id' }
      );
    if (error) throw new Error(`Failed syncing workspace settings: ${error.message}`);
    nextBaseline.metaStr = nextMetaStr;
  }

  // 2. Flatten rows & compute per-table diffs
  const flat = buildFlattenedRows(userId, data, nowIso);

  const computeDiff = (
    nextMap: Map<string, Record<string, unknown>>,
    prevSigMap: Map<string, string>,
    omitKeys: string[] = []
  ) => {
    const toUpsert: Record<string, unknown>[] = [];
    const nextSigs = new Map<string, string>();
    for (const [key, row] of nextMap.entries()) {
      const sig = stableRowSignature(row, omitKeys);
      nextSigs.set(key, sig);
      if (prevSigMap.get(key) !== sig) {
        toUpsert.push(row);
      }
    }
    const toDelete: string[] = [];
    for (const oldKey of prevSigMap.keys()) {
      if (!nextMap.has(oldKey)) {
        toDelete.push(oldKey);
      }
    }
    return { toUpsert, toDelete, nextSigs };
  };

  const wsDiff = computeDiff(flat.workstreams, baseline.workstreams);
  const taskDiff = computeDiff(flat.tasks, baseline.tasks);
  const stepDiff = computeDiff(flat.taskSteps, baseline.taskSteps);
  const evDiff = computeDiff(flat.calendarEvents, baseline.calendarEvents, ['updated_at']);
  const briefDiff = computeDiff(flat.briefs, baseline.briefs);

  await Promise.all([
    upsertInChunks('workstreams', 'user_id,id', wsDiff.toUpsert),
    upsertInChunks('tasks', 'user_id,id', taskDiff.toUpsert),
    upsertInChunks('task_steps', 'user_id,id', stepDiff.toUpsert),
    upsertInChunks('calendar_events', 'user_id,id', evDiff.toUpsert),
    upsertInChunks('meeting_briefs', 'user_id,prep_key', briefDiff.toUpsert),
    deleteByIdsInChunks('task_steps', userId, 'id', stepDiff.toDelete),
    deleteByIdsInChunks('tasks', userId, 'id', taskDiff.toDelete),
    deleteByIdsInChunks('workstreams', userId, 'id', wsDiff.toDelete),
    deleteByIdsInChunks('calendar_events', userId, 'id', evDiff.toDelete),
    deleteByIdsInChunks('meeting_briefs', userId, 'prep_key', briefDiff.toDelete),
  ]);

  nextBaseline.workstreams = wsDiff.nextSigs;
  nextBaseline.tasks = taskDiff.nextSigs;
  nextBaseline.taskSteps = stepDiff.nextSigs;
  nextBaseline.calendarEvents = evDiff.nextSigs;
  nextBaseline.briefs = briefDiff.nextSigs;

  markWorkspaceCacheSynced(userId);
  return nextBaseline;
}
