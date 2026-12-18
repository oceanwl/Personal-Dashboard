import type { TaskLayout, ThemeConfig, TrackerData, Workstream } from '../types/tracker';
import { pickCalMetaDefaults, TRACKER_CAL_KEY } from '../utils/colors';

const IDB_NAME = 'work_tracker_app_db';
const IDB_STORE = 'state';
const IDB_KEY = 'tracker_data_v1';
const UI_LS_KEY = 'wt_ui_prefs_v1';
const VIEW_LS_KEY = 'wt_view_prefs_v1';
export function getSeedSnapshotUrl(): string {
  if (typeof document !== 'undefined' && document.baseURI) {
    try {
      return new URL(
        'assets/aistudio/work-tracker-2026-12-18_0e386d1c.json',
        document.baseURI
      ).toString();
    } catch {
      // fall through
    }
  }
  return './assets/aistudio/work-tracker-2026-12-18_0e386d1c.json';
}

export const DEFAULT_THEME: ThemeConfig = {
  mode: 'dark',
  darkPreset: 'nordic',
  accent: 'emerald',
};

export interface SyncedWorkspacePayload {
  version: string;
  workstreams: Workstream[];
  icsEvents: TrackerData['icsEvents'];
  calMeta: TrackerData['calMeta'];
  icsFeeds: TrackerData['icsFeeds'];
  meetingBriefs: TrackerData['meetingBriefs'];
  lastAutoSync: number | null;
  themeCfg: ThemeConfig;
}

export interface LocalViewPrefs {
  wsIdx: number;
  taskIdx: number;
  sidebarOpen: boolean;
  archiveOpen: boolean;
  remindersOpen: boolean;
  taskLayout: TaskLayout;
}

export const EMPTY_TRACKER_DATA: TrackerData = {
  version: 'wt_v14',
  workstreams: [],
  icsEvents: [],
  calMeta: { [TRACKER_CAL_KEY]: { colorKey: 'coral', enabled: true } },
  icsFeeds: [{ id: 'default-row', name: '', url: '', enabled: true }],
  meetingBriefs: {},
  lastAutoSync: null,
  wsIdx: 0,
  taskIdx: 0,
  sidebarOpen: true,
  archiveOpen: false,
  remindersOpen: true,
  taskLayout: 'focus',
  themeCfg: DEFAULT_THEME,
};

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(IDB_STORE)) {
        req.result.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function readIdb(): Promise<Partial<TrackerData> | null> {
  try {
    const db = await openDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
      req.onsuccess = () => resolve((req.result as Partial<TrackerData>) || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function persistIdb(data: TrackerData): Promise<boolean> {
  try {
    const db = await openDb();
    return await new Promise<boolean>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(data, IDB_KEY);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  } catch {
    return false;
  }
}

export function saveThemePrefsSync(themeCfg: ThemeConfig): void {
  try {
    localStorage.setItem(UI_LS_KEY, JSON.stringify(themeCfg));
  } catch {
    // ignore
  }
}

export function loadThemePrefsSync(): ThemeConfig {
  try {
    const raw = localStorage.getItem(UI_LS_KEY);
    if (raw) return { ...DEFAULT_THEME, ...JSON.parse(raw) };
  } catch {
    // ignore
  }
  return DEFAULT_THEME;
}

export function saveLocalViewPrefs(data: TrackerData): void {
  try {
    const prefs: LocalViewPrefs = {
      wsIdx: data.wsIdx,
      taskIdx: data.taskIdx,
      sidebarOpen: data.sidebarOpen,
      archiveOpen: data.archiveOpen,
      remindersOpen: data.remindersOpen,
      taskLayout: data.taskLayout,
    };
    localStorage.setItem(VIEW_LS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

export function loadLocalViewPrefs(): Partial<LocalViewPrefs> | null {
  try {
    const raw = localStorage.getItem(VIEW_LS_KEY);
    if (raw) return JSON.parse(raw) as Partial<LocalViewPrefs>;
  } catch {
    // ignore
  }
  return null;
}

export function hydrateTrackerData(raw: Partial<TrackerData> | null | undefined): TrackerData {
  const workstreams: Workstream[] = (raw?.workstreams || []).map((w) => ({
    ...w,
    archived: !!w.archived,
    progOverride: w.progOverride ?? null,
    remarks: w.remarks || '',
    deadline: w.deadline || '',
    tasks: (w.tasks || []).map((t) => ({
      ...t,
      due: t.due || '',
      notes: t.notes || '',
      completedOpen: !!t.completedOpen,
      steps: (t.steps || []).map((s) => ({
        ...s,
        notes: s.notes || '',
        current: !!s.current,
        done: !!s.done,
        color: s.color ?? null,
        reminder: !!s.reminder,
        reminderDate: s.reminderDate ?? null,
      })),
    })),
  }));

  const themeCfg: ThemeConfig = {
    ...DEFAULT_THEME,
    ...(raw?.themeCfg || {}),
  };

  const icsEvents = Array.isArray(raw?.icsEvents) ? raw!.icsEvents : [];
  const calMeta = { ...(raw?.calMeta || {}) };
  if (!calMeta[TRACKER_CAL_KEY]) {
    calMeta[TRACKER_CAL_KEY] = pickCalMetaDefaults(calMeta, TRACKER_CAL_KEY, themeCfg.accent);
  }
  icsEvents.forEach((ev) => {
    const src = ev.source || 'Imported Calendar';
    if (!calMeta[src]) {
      calMeta[src] = pickCalMetaDefaults(calMeta, src, themeCfg.accent);
    }
  });

  const rawFeeds = (Array.isArray(raw?.icsFeeds) ? raw!.icsFeeds : []).map((f) => ({
    ...f,
    enabled: f.enabled !== false,
  }));
  const icsFeeds = rawFeeds.length
    ? rawFeeds
    : [{ id: 'default-row', name: '', url: '', enabled: true }];

  const maxWsIdx = Math.max(0, workstreams.length - 1);
  const wsIdx = Math.min(Math.max(0, raw?.wsIdx ?? 0), maxWsIdx);
  const activeWs = workstreams[wsIdx];
  const maxTaskIdx = activeWs ? Math.max(0, activeWs.tasks.length - 1) : 0;
  const taskIdx = Math.min(Math.max(0, raw?.taskIdx ?? 0), maxTaskIdx);

  return {
    version: raw?.version || 'wt_v14',
    exportedAt: raw?.exportedAt,
    workstreams,
    icsEvents,
    calMeta,
    icsFeeds,
    meetingBriefs: raw?.meetingBriefs || {},
    lastAutoSync: raw?.lastAutoSync ?? null,
    wsIdx,
    taskIdx,
    sidebarOpen: raw?.sidebarOpen !== false,
    archiveOpen: !!raw?.archiveOpen,
    remindersOpen: raw?.remindersOpen !== false,
    taskLayout: raw?.taskLayout === 'stack' ? 'stack' : 'focus',
    themeCfg,
  };
}

export function extractSyncedPayload(data: TrackerData): SyncedWorkspacePayload {
  return {
    version: data.version || 'wt_v14',
    workstreams: data.workstreams,
    icsEvents: data.icsEvents,
    calMeta: data.calMeta,
    icsFeeds: data.icsFeeds,
    meetingBriefs: data.meetingBriefs,
    lastAutoSync: data.lastAutoSync ?? null,
    themeCfg: data.themeCfg,
  };
}

export function mergeRemoteWithLocalView(
  remoteRaw: Partial<TrackerData>,
  current: TrackerData,
  useSavedViewPrefs = false
): TrackerData {
  const savedPrefs = useSavedViewPrefs ? loadLocalViewPrefs() : null;
  const hydrated = hydrateTrackerData({
    ...remoteRaw,
    sidebarOpen: savedPrefs?.sidebarOpen ?? current.sidebarOpen,
    archiveOpen: savedPrefs?.archiveOpen ?? current.archiveOpen,
    remindersOpen: savedPrefs?.remindersOpen ?? current.remindersOpen,
    taskLayout: savedPrefs?.taskLayout ?? current.taskLayout,
  });

  // Preserve the currently selected workstream & task by ID when possible
  const curWs = current.workstreams[current.wsIdx];
  const curTask = curWs?.tasks[current.taskIdx];

  let wsIdx = savedPrefs?.wsIdx ?? current.wsIdx;
  if (curWs) {
    const matchedWsIdx = hydrated.workstreams.findIndex((w) => w.id === curWs.id);
    if (matchedWsIdx >= 0) wsIdx = matchedWsIdx;
  }
  wsIdx = Math.min(Math.max(0, wsIdx), Math.max(0, hydrated.workstreams.length - 1));

  const nextWs = hydrated.workstreams[wsIdx];
  let taskIdx = savedPrefs?.taskIdx ?? current.taskIdx;
  if (curTask && nextWs) {
    const matchedTaskIdx = nextWs.tasks.findIndex((t) => t.id === curTask.id);
    if (matchedTaskIdx >= 0) taskIdx = matchedTaskIdx;
  }
  taskIdx = nextWs
    ? Math.min(Math.max(0, taskIdx), Math.max(0, nextWs.tasks.length - 1))
    : 0;

  return {
    ...hydrated,
    wsIdx,
    taskIdx,
  };
}

export interface ServerSyncResponse {
  unchanged: boolean;
  revision: number;
  updatedAt: number;
  state?: Partial<TrackerData>;
}

export async function fetchServerSyncState(sinceRevision?: number): Promise<ServerSyncResponse> {
  const qs =
    typeof sinceRevision === 'number' && Number.isFinite(sinceRevision)
      ? `?sinceRevision=${encodeURIComponent(String(sinceRevision))}`
      : '';
  const resp = await fetch(`/api/sync/state${qs}`, {
    method: 'GET',
    cache: 'no-store',
  });
  if (!resp.ok) {
    throw new Error(`Sync fetch failed (${resp.status})`);
  }
  const ct = resp.headers.get('content-type') || '';
  if (!ct.includes('application/json')) {
    throw new Error('Static host returned non-JSON sync response');
  }
  const data = (await resp.json()) as ServerSyncResponse;
  if (typeof data?.revision !== 'number') {
    throw new Error('Invalid sync payload');
  }
  return data;
}

export async function pushServerSyncState(
  data: TrackerData,
  clientId: string
): Promise<{ ok: boolean; revision: number; updatedAt: number }> {
  const resp = await fetch('/api/sync/state', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      clientId,
      state: extractSyncedPayload(data),
    }),
  });
  if (!resp.ok) {
    throw new Error(`Sync save failed (${resp.status})`);
  }
  return (await resp.json()) as { ok: boolean; revision: number; updatedAt: number };
}

export function beaconServerSyncState(data: TrackerData, clientId: string): void {
  try {
    const body = JSON.stringify({
      clientId,
      state: extractSyncedPayload(data),
    });
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([body], { type: 'text/plain;charset=UTF-8' });
      const sent = navigator.sendBeacon('/api/sync/state', blob);
      if (sent) return;
    }
    void fetch('/api/sync/state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true,
    });
  } catch {
    // ignore unload errors
  }
}

export async function resetServerSyncState(
  clientId: string
): Promise<{ ok: boolean; revision: number; updatedAt: number; state: Partial<TrackerData> }> {
  const resp = await fetch('/api/sync/reset', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientId }),
  });
  if (!resp.ok) {
    throw new Error(`Reset failed (${resp.status})`);
  }
  return (await resp.json()) as {
    ok: boolean;
    revision: number;
    updatedAt: number;
    state: Partial<TrackerData>;
  };
}

export async function fetchBundledSeedData(): Promise<TrackerData> {
  const resp = await fetch(getSeedSnapshotUrl());
  if (!resp.ok) {
    throw new Error(`Unable to load built-in workspace data (${resp.status})`);
  }
  const json = (await resp.json()) as Partial<TrackerData>;
  return hydrateTrackerData(json);
}

export async function loadInitialTrackerData(): Promise<{
  data: TrackerData;
  revision: number;
  hasSyncBackend: boolean;
}> {
  const savedPrefs = loadLocalViewPrefs();

  // 1. Authoritative Express sync server (when running with Node backend)
  try {
    const remote = await fetchServerSyncState();
    if (!remote.unchanged && remote.state) {
      const merged = hydrateTrackerData({
        ...remote.state,
        ...(savedPrefs || {}),
      });
      saveThemePrefsSync(merged.themeCfg);
      void persistIdb(merged);
      return { data: merged, revision: remote.revision, hasSyncBackend: true };
    }
  } catch {
    // Static host (e.g. GitHub Pages) or offline fallback below
  }

  // 2. IndexedDB offline/browser cache
  const idbData = await readIdb();
  if (idbData && Array.isArray(idbData.workstreams)) {
    const hydrated = hydrateTrackerData({ ...idbData, ...(savedPrefs || {}) });
    return { data: hydrated, revision: 0, hasSyncBackend: false };
  }

  // 3. Legacy localStorage migration fallback
  try {
    for (const k of ['wt_v14', 'wt_v13', 'wt_v12']) {
      const r = localStorage.getItem(k);
      if (r) {
        const parsed = JSON.parse(r) as Partial<TrackerData>;
        const hydrated = hydrateTrackerData({ ...parsed, ...(savedPrefs || {}) });
        await persistIdb(hydrated);
        return { data: hydrated, revision: 0, hasSyncBackend: false };
      }
    }
  } catch {
    // ignore
  }

  // 4. Static bundled seed snapshot fallback
  try {
    const seeded = await fetchBundledSeedData();
    await persistIdb(seeded);
    saveThemePrefsSync(seeded.themeCfg);
    return { data: seeded, revision: 0, hasSyncBackend: false };
  } catch {
    return { data: EMPTY_TRACKER_DATA, revision: 0, hasSyncBackend: false };
  }
}

export async function saveLocalCache(data: TrackerData): Promise<void> {
  saveThemePrefsSync(data.themeCfg);
  saveLocalViewPrefs(data);
  const ok = await persistIdb(data);
  if (!ok) {
    try {
      localStorage.setItem('wt_v14', JSON.stringify(data));
    } catch {
      // ignore quota error
    }
  }
}

export interface SyncSocketCallbacks {
  onHello: (revision: number) => void;
  onRemoteState: (msg: {
    revision: number;
    updatedAt: number;
    originClientId: string;
    state: Partial<TrackerData>;
  }) => void;
  onReconnect: () => void;
}

export function connectSyncWebSocket(callbacks: SyncSocketCallbacks): () => void {
  let ws: WebSocket | null = null;
  let closed = false;
  let retryTimer: number | null = null;
  let pingTimer: number | null = null;
  let attempt = 0;
  let hasOpenedOnce = false;

  const scheduleReconnect = () => {
    if (closed) return;
    const delay = Math.min(10000, 800 * Math.pow(1.6, attempt));
    attempt += 1;
    retryTimer = window.setTimeout(connect, delay);
  };

  const connect = () => {
    if (closed || typeof window === 'undefined') return;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws/sync`;
    try {
      ws = new WebSocket(url);
    } catch {
      scheduleReconnect();
      return;
    }

    ws.onopen = () => {
      attempt = 0;
      if (hasOpenedOnce) {
        callbacks.onReconnect();
      }
      hasOpenedOnce = true;
      if (pingTimer) window.clearInterval(pingTimer);
      pingTimer = window.setInterval(() => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'ping' }));
        }
      }, 20000);
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as {
          type?: string;
          revision?: number;
          updatedAt?: number;
          originClientId?: string;
          state?: Partial<TrackerData>;
        };
        if (msg.type === 'hello' && typeof msg.revision === 'number') {
          callbacks.onHello(msg.revision);
        } else if (
          msg.type === 'state:updated' &&
          typeof msg.revision === 'number' &&
          msg.state
        ) {
          callbacks.onRemoteState({
            revision: msg.revision,
            updatedAt: msg.updatedAt || Date.now(),
            originClientId: msg.originClientId || '',
            state: msg.state,
          });
        }
      } catch {
        // ignore malformed frames
      }
    };

    ws.onclose = () => {
      if (pingTimer) {
        window.clearInterval(pingTimer);
        pingTimer = null;
      }
      scheduleReconnect();
    };

    ws.onerror = () => {
      try {
        ws?.close();
      } catch {
        // ignore
      }
    };
  };

  connect();

  return () => {
    closed = true;
    if (retryTimer) window.clearTimeout(retryTimer);
    if (pingTimer) window.clearInterval(pingTimer);
    if (ws) {
      try {
        ws.close();
      } catch {
        // ignore
      }
    }
  };
}
