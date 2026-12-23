import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import type {
  AccentKey,
  CalMetaEntry,
  DarkPreset,
  IcsEvent,
  IcsFeed,
  MeetingBrief,
  PriorityLevel,
  ThemeConfig,
  ThemeMode,
  TrackerData,
  Workstream,
} from '../types/tracker';
import { pickCalMetaDefaults, TRACKER_CAL_KEY } from '../utils/colors';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  DEFAULT_THEME,
  EMPTY_TRACKER_DATA,
  fetchBundledSeedData,
  fetchServerSyncState,
  hydrateTrackerData,
} from './storage';

const WORKSPACE_DOC_ID = 'main';
const MAX_CHUNK_BYTES = 220_000;
const MAX_CHUNK_EVENTS = 300;
const MAX_CHUNKS = 100;
const MAX_WORKSTREAMS = 200;
const MAX_TASKS_PER_WS = 200;
const MAX_FEEDS = 50;
const MAX_CAL_META_KEYS = 60;
const MAX_BRIEFS = 500;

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

export interface CloudWorkspaceSnapshot {
  metaLoaded: boolean;
  metaExists: boolean;
  version: string;
  calMeta: Record<string, CalMetaEntry>;
  icsFeeds: IcsFeed[];
  themeCfg: ThemeConfig;
  lastAutoSync: number | null;
  workstreams: Workstream[];
  meetingBriefs: Record<string, MeetingBrief>;
  icsEvents: IcsEvent[];
}

export interface CloudSyncBaseline {
  metaStr: string;
  workstreams: Map<string, string>;
  briefs: Map<string, string>;
  icsChunks: Map<string, string>;
}

function clampStr(val: unknown, maxLen: number, fallback = ''): string {
  const s = typeof val === 'string' ? val : fallback;
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function stripUndefined<T>(val: T): T {
  if (Array.isArray(val)) {
    return val.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (val && typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return val;
}

function fnv1aHex(input: string, seed: number): string {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

export function toBriefDocId(prepKey: string): string {
  const h1 = fnv1aHex(prepKey, 0x811c9dc5);
  const h2 = fnv1aHex(`b2:${prepKey}`, 0x9e3779b9);
  const h3 = fnv1aHex(`b3:${prepKey}`, 0x85ebca6b);
  return `brief_${h1}_${h2}_${h3}`;
}

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned || `id_${Date.now().toString(36)}`;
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

const CLOUD_TRACKER_CAL_KEY = 'tracker_builtin';
const RESERVED_FIELD_RE = /^__.*__$/;
const RESERVED_KEY_PREFIX = 'esc_reserved_';

function encodeCalMetaForCloud(
  raw: Record<string, CalMetaEntry>
): Record<string, CalMetaEntry> {
  const out: Record<string, CalMetaEntry> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!k) continue;
    let cloudKey = k;
    if (k === TRACKER_CAL_KEY) {
      cloudKey = CLOUD_TRACKER_CAL_KEY;
    } else if (RESERVED_FIELD_RE.test(k)) {
      cloudKey = `${RESERVED_KEY_PREFIX}${k}`;
    }
    out[cloudKey] = v;
  }
  return out;
}

function decodeCalMetaFromCloud(
  raw: Record<string, CalMetaEntry> | undefined,
  accent: AccentKey
): Record<string, CalMetaEntry> {
  const decoded: Record<string, CalMetaEntry> = {};
  for (const [k, v] of Object.entries(raw || {})) {
    if (!k) continue;
    let appKey = k;
    if (k === CLOUD_TRACKER_CAL_KEY || k === TRACKER_CAL_KEY) {
      appKey = TRACKER_CAL_KEY;
    } else if (k.startsWith(RESERVED_KEY_PREFIX)) {
      appKey = k.slice(RESERVED_KEY_PREFIX.length);
    }
    decoded[appKey] = v;
  }
  return normalizeCalMeta(decoded, accent);
}

function normalizeCalMeta(
  raw: Record<string, CalMetaEntry> | undefined,
  accent: AccentKey
): Record<string, CalMetaEntry> {
  const entries = Object.entries(raw || {}).slice(0, MAX_CAL_META_KEYS);
  const out: Record<string, CalMetaEntry> = {};
  for (const [k, v] of entries) {
    if (!k) continue;
    out[clampStr(k, 120)] = {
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
  const list = Array.isArray(raw) ? raw.slice(0, MAX_FEEDS) : [];
  if (!list.length) {
    return [{ id: 'default-row', name: '', url: '', enabled: true }];
  }
  return list.map((f, idx) =>
    stripUndefined({
      id: sanitizeId(f.id || `feed_${idx}`),
      name: clampStr(f.name, 120),
      customName: f.customName !== undefined ? clampStr(f.customName, 120) : undefined,
      url: clampStr(f.url, 2048),
      syncedSource: f.syncedSource !== undefined ? clampStr(f.syncedSource, 120) : undefined,
      enabled: f.enabled !== false,
    })
  );
}

function buildMetaPayload(data: TrackerData) {
  const themeCfg = normalizeThemeCfg(data.themeCfg);
  const calMeta = encodeCalMetaForCloud(normalizeCalMeta(data.calMeta, themeCfg.accent));
  const icsFeeds = normalizeIcsFeeds(data.icsFeeds);
  const version = clampStr(data.version, 32, 'wt_v14') || 'wt_v14';
  const lastAutoSync =
    typeof data.lastAutoSync === 'number' && Number.isFinite(data.lastAutoSync)
      ? data.lastAutoSync
      : null;
  return { version, calMeta, icsFeeds, themeCfg, lastAutoSync };
}

function buildWorkstreamPayload(ws: Workstream, order: number) {
  const safeId = sanitizeId(ws.id);
  const priority: PriorityLevel = VALID_PRIORITIES.has(ws.priority) ? ws.priority : 'medium';
  const progOverride =
    typeof ws.progOverride === 'number' && Number.isFinite(ws.progOverride)
      ? Math.min(100, Math.max(0, ws.progOverride))
      : null;
  const tasks = stripUndefined((ws.tasks || []).slice(0, MAX_TASKS_PER_WS));
  return {
    id: safeId,
    name: clampStr(ws.name, 200, 'Untitled Workstream') || 'Untitled Workstream',
    deadline: clampStr(ws.deadline, 32),
    priority,
    progOverride,
    remarks: clampStr(ws.remarks, 10000),
    archived: !!ws.archived,
    order: Math.min(10000, Math.max(0, order)),
    tasks,
    clientCreatedAt:
      typeof ws.createdAt === 'number' && Number.isFinite(ws.createdAt) ? ws.createdAt : null,
    clientUpdatedAt:
      typeof ws.updatedAt === 'number' && Number.isFinite(ws.updatedAt) ? ws.updatedAt : null,
  };
}

function buildBriefPayload(prepKey: string, brief: MeetingBrief) {
  return {
    prepKey: clampStr(prepKey, 512),
    title: clampStr(brief.title, 300),
    dateStr: clampStr(brief.dateStr, 32),
    timeStr: clampStr(brief.timeStr, 120),
    calLabel: clampStr(brief.calLabel, 120),
    text: clampStr(brief.text, 50000),
    clientUpdatedAt:
      typeof brief.updatedAt === 'number' && Number.isFinite(brief.updatedAt)
        ? brief.updatedAt
        : Date.now(),
  };
}

export interface IcsChunkData {
  id: string;
  chunkIndex: number;
  source: string;
  events: IcsEvent[];
}

export function chunkIcsEvents(events: IcsEvent[]): IcsChunkData[] {
  const bySource = new Map<string, IcsEvent[]>();
  for (const ev of events || []) {
    const src = clampStr(ev?.source || 'Imported Calendar', 200);
    const list = bySource.get(src);
    if (list) list.push(ev);
    else bySource.set(src, [ev]);
  }

  const chunks: IcsChunkData[] = [];
  const sortedSources = Array.from(bySource.keys()).sort();

  for (const src of sortedSources) {
    const list = bySource.get(src) || [];
    let current: IcsEvent[] = [];
    let currentBytes = 0;

    for (const ev of list) {
      if (chunks.length >= MAX_CHUNKS) break;
      const sanitized = stripUndefined({
        ...ev,
        source: src,
      });
      const evBytes = JSON.stringify(sanitized).length;
      if (
        current.length > 0 &&
        (current.length >= MAX_CHUNK_EVENTS || currentBytes + evBytes > MAX_CHUNK_BYTES)
      ) {
        const idx = chunks.length;
        chunks.push({
          id: `chunk_${idx}`,
          chunkIndex: idx,
          source: src,
          events: current,
        });
        current = [];
        currentBytes = 0;
      }
      if (chunks.length >= MAX_CHUNKS) break;
      current.push(sanitized);
      currentBytes += evBytes;
    }

    if (current.length > 0 && chunks.length < MAX_CHUNKS) {
      const idx = chunks.length;
      chunks.push({
        id: `chunk_${idx}`,
        chunkIndex: idx,
        source: src,
        events: current,
      });
    }
  }

  return chunks;
}

export function createSyncBaseline(data: TrackerData): CloudSyncBaseline {
  const metaStr = JSON.stringify(buildMetaPayload(data));
  const workstreams = new Map<string, string>();
  (data.workstreams || []).slice(0, MAX_WORKSTREAMS).forEach((ws, idx) => {
    const p = buildWorkstreamPayload(ws, idx);
    workstreams.set(p.id, JSON.stringify(p));
  });
  const briefs = new Map<string, string>();
  Object.entries(data.meetingBriefs || {})
    .slice(0, MAX_BRIEFS)
    .forEach(([prepKey, brief]) => {
      if (!prepKey) return;
      const docId = toBriefDocId(prepKey);
      briefs.set(docId, JSON.stringify(buildBriefPayload(prepKey, brief)));
    });
  const icsChunks = new Map<string, string>();
  for (const chunk of chunkIcsEvents(data.icsEvents || [])) {
    icsChunks.set(
      chunk.id,
      JSON.stringify({
        chunkIndex: chunk.chunkIndex,
        source: chunk.source,
        events: chunk.events,
      })
    );
  }
  return { metaStr, workstreams, briefs, icsChunks };
}

export async function checkWorkspaceExists(uid: string): Promise<boolean> {
  const path = `users/${uid}/workspaces/${WORKSPACE_DOC_ID}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'workspaces', WORKSPACE_DOC_ID));
    return snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function loadExistingSeedOrLocalData(): Promise<TrackerData> {
  // 1. Check existing server sync snapshot if running with Express backend
  try {
    const remote = await fetchServerSyncState();
    if (!remote.unchanged && remote.state && Array.isArray(remote.state.workstreams)) {
      return hydrateTrackerData(remote.state);
    }
  } catch {
    // ignore if static host or offline
  }

  // 2. Check browser IndexedDB cache from pre-cloud version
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

  // 3. Fallback to bundled snapshot JSON
  try {
    return await fetchBundledSeedData();
  } catch {
    return EMPTY_TRACKER_DATA;
  }
}

function getFirestoreErrorCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err) {
    return String((err as { code?: unknown }).code || '');
  }
  return '';
}

export async function initializeCloudWorkspace(
  uid: string,
  initialData: TrackerData,
  replaceExisting = false
): Promise<CloudSyncBaseline> {
  const metaPath = `users/${uid}/workspaces/${WORKSPACE_DOC_ID}`;
  const metaRef = doc(db, 'users', uid, 'workspaces', WORKSPACE_DOC_ID);
  const metaPayload = buildMetaPayload(initialData);

  // Inspect existing docs first so we preserve immutable createdAt on retries/resets
  const [wsSnap, briefSnap, chunkSnap, existingMeta] = await Promise.all([
    getDocs(
      query(
        collection(db, 'users', uid, 'workstreams'),
        where('ownerId', '==', uid),
        limit(MAX_WORKSTREAMS)
      )
    ).catch((error) =>
      handleFirestoreError(error, OperationType.LIST, `users/${uid}/workstreams`)
    ),
    getDocs(
      query(
        collection(db, 'users', uid, 'meetingBriefs'),
        where('ownerId', '==', uid),
        limit(MAX_BRIEFS)
      )
    ).catch((error) =>
      handleFirestoreError(error, OperationType.LIST, `users/${uid}/meetingBriefs`)
    ),
    getDocs(
      query(
        collection(db, 'users', uid, 'icsChunks'),
        where('ownerId', '==', uid),
        limit(MAX_CHUNKS)
      )
    ).catch((error) =>
      handleFirestoreError(error, OperationType.LIST, `users/${uid}/icsChunks`)
    ),
    getDoc(metaRef).catch((error) =>
      handleFirestoreError(error, OperationType.GET, metaPath)
    ),
  ]);

  const existingWsIds = new Set<string>();
  wsSnap.forEach((d) => existingWsIds.add(d.id));
  const existingBriefIds = new Set<string>();
  briefSnap.forEach((d) => existingBriefIds.add(d.id));
  const existingChunkIds = new Set<string>();
  chunkSnap.forEach((d) => existingChunkIds.add(d.id));

  const wsList = (initialData.workstreams || []).slice(0, MAX_WORKSTREAMS);
  const wsPayloads = wsList.map((ws, idx) => buildWorkstreamPayload(ws, idx));
  const nextWsIds = new Set(wsPayloads.map((p) => p.id));

  const briefEntries = Object.entries(initialData.meetingBriefs || {})
    .slice(0, MAX_BRIEFS)
    .filter(([prepKey]) => !!prepKey)
    .map(([prepKey, brief]) => ({
      docId: toBriefDocId(prepKey),
      payload: buildBriefPayload(prepKey, brief),
    }));
  const nextBriefIds = new Set(briefEntries.map((b) => b.docId));

  const chunks = chunkIcsEvents(initialData.icsEvents || []);
  const nextChunkIds = new Set(chunks.map((c) => c.id));

  // If replacing an existing workspace, delete obsolete documents first
  if (replaceExisting) {
    const delBatch = writeBatch(db);
    let hasDeletes = false;
    wsSnap.forEach((d) => {
      if (!nextWsIds.has(d.id)) {
        delBatch.delete(d.ref);
        hasDeletes = true;
      }
    });
    briefSnap.forEach((d) => {
      if (!nextBriefIds.has(d.id)) {
        delBatch.delete(d.ref);
        hasDeletes = true;
      }
    });
    chunkSnap.forEach((d) => {
      if (!nextChunkIds.has(d.id)) {
        delBatch.delete(d.ref);
        hasDeletes = true;
      }
    });
    if (hasDeletes) {
      try {
        await delBatch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `users/${uid}`);
      }
    }
  }

  // Write workstreams & briefs BEFORE workspaces/main so listeners never render an empty state
  if (wsPayloads.length > 0 || briefEntries.length > 0) {
    const batch = writeBatch(db);
    wsPayloads.forEach((p) => {
      const ref = doc(db, 'users', uid, 'workstreams', p.id);
      if (existingWsIds.has(p.id)) {
        batch.update(ref, {
          name: p.name,
          deadline: p.deadline,
          priority: p.priority,
          progOverride: p.progOverride,
          remarks: p.remarks,
          archived: p.archived,
          order: p.order,
          tasks: p.tasks,
          clientUpdatedAt: p.clientUpdatedAt,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(ref, {
          ownerId: uid,
          ...p,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    });
    briefEntries.forEach(({ docId, payload }) => {
      const ref = doc(db, 'users', uid, 'meetingBriefs', docId);
      if (existingBriefIds.has(docId)) {
        batch.update(ref, {
          title: payload.title,
          dateStr: payload.dateStr,
          timeStr: payload.timeStr,
          calLabel: payload.calLabel,
          text: payload.text,
          clientUpdatedAt: payload.clientUpdatedAt,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(ref, {
          ownerId: uid,
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    });
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${uid}/workstreams`);
    }
  }

  // Write chunked calendar events preserving createdAt if a chunk already exists
  for (const chunk of chunks) {
    const cPath = `users/${uid}/icsChunks/${chunk.id}`;
    const cRef = doc(db, 'users', uid, 'icsChunks', chunk.id);
    try {
      if (existingChunkIds.has(chunk.id)) {
        await updateDoc(cRef, {
          chunkIndex: chunk.chunkIndex,
          source: chunk.source,
          events: chunk.events,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(cRef, {
          ownerId: uid,
          chunkIndex: chunk.chunkIndex,
          source: chunk.source,
          events: chunk.events,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, cPath);
    }
  }

  // Commit workspaces/main LAST as the readiness marker
  try {
    if (existingMeta.exists()) {
      await updateDoc(metaRef, {
        ...metaPayload,
        seedInitialized: true,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(metaRef, {
        ownerId: uid,
        ...metaPayload,
        seedInitialized: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, metaPath);
  }

  return createSyncBaseline(initialData);
}

export async function syncWorkspaceDiffToCloud(
  uid: string,
  baseline: CloudSyncBaseline,
  data: TrackerData
): Promise<CloudSyncBaseline> {
  const nextBaseline: CloudSyncBaseline = {
    metaStr: baseline.metaStr,
    workstreams: new Map(baseline.workstreams),
    briefs: new Map(baseline.briefs),
    icsChunks: new Map(baseline.icsChunks),
  };

  // 1. Workspace metadata diff
  const metaPayload = buildMetaPayload(data);
  const nextMetaStr = JSON.stringify(metaPayload);
  if (nextMetaStr !== baseline.metaStr) {
    const metaPath = `users/${uid}/workspaces/${WORKSPACE_DOC_ID}`;
    const metaRef = doc(db, 'users', uid, 'workspaces', WORKSPACE_DOC_ID);
    try {
      await updateDoc(metaRef, {
        ...metaPayload,
        seedInitialized: true,
        updatedAt: serverTimestamp(),
      });
      nextBaseline.metaStr = nextMetaStr;
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, metaPath);
    }
  }

  const upsertDocSafe = async (
    ref: ReturnType<typeof doc>,
    createData: Record<string, unknown>,
    updateData: Record<string, unknown>,
    path: string,
    preferUpdate: boolean
  ) => {
    if (preferUpdate) {
      try {
        await updateDoc(ref, updateData);
        return;
      } catch (err) {
        if (getFirestoreErrorCode(err) === 'not-found') {
          try {
            await setDoc(ref, createData);
            return;
          } catch (createErr) {
            handleFirestoreError(createErr, OperationType.CREATE, path);
          }
        }
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    } else {
      try {
        await setDoc(ref, createData);
        return;
      } catch (err) {
        // Handle multi-device create race where another tab/PWA created the doc first
        if (getFirestoreErrorCode(err) === 'permission-denied') {
          try {
            await updateDoc(ref, updateData);
            return;
          } catch {
            // Fall through to report the original create error
          }
        }
        handleFirestoreError(err, OperationType.CREATE, path);
      }
    }
  };

  // 2. Workstreams diff
  const nextWsMap = new Map<string, ReturnType<typeof buildWorkstreamPayload>>();
  (data.workstreams || []).slice(0, MAX_WORKSTREAMS).forEach((ws, idx) => {
    const p = buildWorkstreamPayload(ws, idx);
    nextWsMap.set(p.id, p);
  });

  const wsWrites: Promise<void>[] = [];
  for (const [id, payload] of nextWsMap.entries()) {
    const str = JSON.stringify(payload);
    const prevStr = baseline.workstreams.get(id);
    if (str === prevStr) continue;
    const wsPath = `users/${uid}/workstreams/${id}`;
    const wsRef = doc(db, 'users', uid, 'workstreams', id);
    const createPayload = {
      ownerId: uid,
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    const updatePayload = {
      name: payload.name,
      deadline: payload.deadline,
      priority: payload.priority,
      progOverride: payload.progOverride,
      remarks: payload.remarks,
      archived: payload.archived,
      order: payload.order,
      tasks: payload.tasks,
      clientUpdatedAt: payload.clientUpdatedAt,
      updatedAt: serverTimestamp(),
    };
    wsWrites.push(
      upsertDocSafe(wsRef, createPayload, updatePayload, wsPath, prevStr !== undefined).then(
        () => {
          nextBaseline.workstreams.set(id, str);
        }
      )
    );
  }
  for (const oldId of baseline.workstreams.keys()) {
    if (nextWsMap.has(oldId)) continue;
    const wsPath = `users/${uid}/workstreams/${oldId}`;
    wsWrites.push(
      deleteDoc(doc(db, 'users', uid, 'workstreams', oldId))
        .then(() => {
          nextBaseline.workstreams.delete(oldId);
        })
        .catch((error) => {
          if (getFirestoreErrorCode(error) === 'not-found') {
            nextBaseline.workstreams.delete(oldId);
            return;
          }
          handleFirestoreError(error, OperationType.DELETE, wsPath);
        })
    );
  }
  if (wsWrites.length) await Promise.all(wsWrites);

  // 3. Meeting briefs diff
  const nextBriefMap = new Map<string, ReturnType<typeof buildBriefPayload>>();
  Object.entries(data.meetingBriefs || {})
    .slice(0, MAX_BRIEFS)
    .forEach(([prepKey, brief]) => {
      if (!prepKey) return;
      nextBriefMap.set(toBriefDocId(prepKey), buildBriefPayload(prepKey, brief));
    });

  const briefWrites: Promise<void>[] = [];
  for (const [docId, payload] of nextBriefMap.entries()) {
    const str = JSON.stringify(payload);
    const prevStr = baseline.briefs.get(docId);
    if (str === prevStr) continue;
    const bPath = `users/${uid}/meetingBriefs/${docId}`;
    const bRef = doc(db, 'users', uid, 'meetingBriefs', docId);
    const createPayload = {
      ownerId: uid,
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    const updatePayload = {
      title: payload.title,
      dateStr: payload.dateStr,
      timeStr: payload.timeStr,
      calLabel: payload.calLabel,
      text: payload.text,
      clientUpdatedAt: payload.clientUpdatedAt,
      updatedAt: serverTimestamp(),
    };
    briefWrites.push(
      upsertDocSafe(bRef, createPayload, updatePayload, bPath, prevStr !== undefined).then(
        () => {
          nextBaseline.briefs.set(docId, str);
        }
      )
    );
  }
  for (const oldDocId of baseline.briefs.keys()) {
    if (nextBriefMap.has(oldDocId)) continue;
    const bPath = `users/${uid}/meetingBriefs/${oldDocId}`;
    briefWrites.push(
      deleteDoc(doc(db, 'users', uid, 'meetingBriefs', oldDocId))
        .then(() => {
          nextBaseline.briefs.delete(oldDocId);
        })
        .catch((error) => {
          if (getFirestoreErrorCode(error) === 'not-found') {
            nextBaseline.briefs.delete(oldDocId);
            return;
          }
          handleFirestoreError(error, OperationType.DELETE, bPath);
        })
    );
  }
  if (briefWrites.length) await Promise.all(briefWrites);

  // 4. Chunked ICS events diff
  const nextChunks = chunkIcsEvents(data.icsEvents || []);
  const nextChunkMap = new Map<string, IcsChunkData>();
  for (const c of nextChunks) nextChunkMap.set(c.id, c);

  const chunkWrites: Promise<void>[] = [];
  for (const [id, c] of nextChunkMap.entries()) {
    const str = JSON.stringify({
      chunkIndex: c.chunkIndex,
      source: c.source,
      events: c.events,
    });
    const prevStr = baseline.icsChunks.get(id);
    if (str === prevStr) continue;
    const cPath = `users/${uid}/icsChunks/${id}`;
    const cRef = doc(db, 'users', uid, 'icsChunks', id);
    const createPayload = {
      ownerId: uid,
      chunkIndex: c.chunkIndex,
      source: c.source,
      events: c.events,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    const updatePayload = {
      chunkIndex: c.chunkIndex,
      source: c.source,
      events: c.events,
      updatedAt: serverTimestamp(),
    };
    chunkWrites.push(
      upsertDocSafe(cRef, createPayload, updatePayload, cPath, prevStr !== undefined).then(
        () => {
          nextBaseline.icsChunks.set(id, str);
        }
      )
    );
  }
  for (const oldId of baseline.icsChunks.keys()) {
    if (nextChunkMap.has(oldId)) continue;
    const cPath = `users/${uid}/icsChunks/${oldId}`;
    chunkWrites.push(
      deleteDoc(doc(db, 'users', uid, 'icsChunks', oldId))
        .then(() => {
          nextBaseline.icsChunks.delete(oldId);
        })
        .catch((error) => {
          if (getFirestoreErrorCode(error) === 'not-found') {
            nextBaseline.icsChunks.delete(oldId);
            return;
          }
          handleFirestoreError(error, OperationType.DELETE, cPath);
        })
    );
  }
  if (chunkWrites.length) await Promise.all(chunkWrites);

  return nextBaseline;
}

export interface SubscribeCallbacks {
  onSnapshot: (state: CloudWorkspaceSnapshot) => void;
  onError: (err: unknown) => void;
}

export function subscribeCloudWorkspace(
  uid: string,
  callbacks: SubscribeCallbacks
): () => void {
  let metaLoaded = false;
  let wsLoaded = false;
  let briefsLoaded = false;
  let chunksLoaded = false;

  const current: CloudWorkspaceSnapshot = {
    metaLoaded: false,
    metaExists: false,
    version: 'wt_v14',
    calMeta: { [TRACKER_CAL_KEY]: { colorKey: 'coral', enabled: true } },
    icsFeeds: [{ id: 'default-row', name: '', url: '', enabled: true }],
    themeCfg: DEFAULT_THEME,
    lastAutoSync: null,
    workstreams: [],
    meetingBriefs: {},
    icsEvents: [],
  };

  const emitIfReady = () => {
    if (!metaLoaded || !wsLoaded || !briefsLoaded || !chunksLoaded) return;
    callbacks.onSnapshot({
      ...current,
      metaLoaded: true,
    });
  };

  const unsubs: Unsubscribe[] = [];

  const handleListenerError = (
    err: unknown,
    op: OperationType,
    path: string
  ) => {
    const code = getFirestoreErrorCode(err);
    callbacks.onError(err);
    if (code === 'unavailable' || code === 'resource-exhausted') {
      return;
    }
    handleFirestoreError(err, op, path);
  };

  const metaPath = `users/${uid}/workspaces/${WORKSPACE_DOC_ID}`;
  unsubs.push(
    onSnapshot(
      doc(db, 'users', uid, 'workspaces', WORKSPACE_DOC_ID),
      (snap) => {
        metaLoaded = true;
        current.metaExists = snap.exists();
        if (snap.exists()) {
          const d = snap.data();
          const themeCfg = normalizeThemeCfg(d.themeCfg as Partial<ThemeConfig>);
          current.version = typeof d.version === 'string' ? d.version : 'wt_v14';
          current.themeCfg = themeCfg;
          current.calMeta = decodeCalMetaFromCloud(
            d.calMeta as Record<string, CalMetaEntry>,
            themeCfg.accent
          );
          current.icsFeeds = normalizeIcsFeeds(d.icsFeeds as IcsFeed[]);
          current.lastAutoSync = typeof d.lastAutoSync === 'number' ? d.lastAutoSync : null;
        }
        emitIfReady();
      },
      (err) => {
        handleListenerError(err, OperationType.GET, metaPath);
      }
    )
  );

  const wsPath = `users/${uid}/workstreams`;
  unsubs.push(
    onSnapshot(
      query(
        collection(db, 'users', uid, 'workstreams'),
        where('ownerId', '==', uid),
        limit(MAX_WORKSTREAMS)
      ),
      (snap) => {
        wsLoaded = true;
        const rows: { order: number; ws: Workstream }[] = [];
        snap.forEach((docSnap) => {
          const d = docSnap.data();
          rows.push({
            order: typeof d.order === 'number' ? d.order : rows.length,
            ws: {
              id: typeof d.id === 'string' ? d.id : docSnap.id,
              name: typeof d.name === 'string' ? d.name : 'Untitled Workstream',
              deadline: typeof d.deadline === 'string' ? d.deadline : '',
              priority: VALID_PRIORITIES.has(d.priority as PriorityLevel)
                ? (d.priority as PriorityLevel)
                : 'medium',
              progOverride: typeof d.progOverride === 'number' ? d.progOverride : null,
              remarks: typeof d.remarks === 'string' ? d.remarks : '',
              archived: !!d.archived,
              tasks: Array.isArray(d.tasks) ? d.tasks : [],
              createdAt:
                typeof d.clientCreatedAt === 'number' ? d.clientCreatedAt : undefined,
              updatedAt:
                typeof d.clientUpdatedAt === 'number' ? d.clientUpdatedAt : undefined,
            },
          });
        });
        rows.sort((a, b) => a.order - b.order);
        current.workstreams = rows.map((r) => r.ws);
        emitIfReady();
      },
      (err) => {
        handleListenerError(err, OperationType.LIST, wsPath);
      }
    )
  );

  const briefsPath = `users/${uid}/meetingBriefs`;
  unsubs.push(
    onSnapshot(
      query(
        collection(db, 'users', uid, 'meetingBriefs'),
        where('ownerId', '==', uid),
        limit(MAX_BRIEFS)
      ),
      (snap) => {
        briefsLoaded = true;
        const map: Record<string, MeetingBrief> = {};
        snap.forEach((docSnap) => {
          const d = docSnap.data();
          if (typeof d.prepKey !== 'string' || !d.prepKey) return;
          map[d.prepKey] = {
            title: typeof d.title === 'string' ? d.title : '',
            dateStr: typeof d.dateStr === 'string' ? d.dateStr : '',
            timeStr: typeof d.timeStr === 'string' ? d.timeStr : '',
            calLabel: typeof d.calLabel === 'string' ? d.calLabel : '',
            text: typeof d.text === 'string' ? d.text : '',
            updatedAt: typeof d.clientUpdatedAt === 'number' ? d.clientUpdatedAt : Date.now(),
          };
        });
        current.meetingBriefs = map;
        emitIfReady();
      },
      (err) => {
        handleListenerError(err, OperationType.LIST, briefsPath);
      }
    )
  );

  const chunksPath = `users/${uid}/icsChunks`;
  unsubs.push(
    onSnapshot(
      query(
        collection(db, 'users', uid, 'icsChunks'),
        where('ownerId', '==', uid),
        limit(MAX_CHUNKS)
      ),
      (snap) => {
        chunksLoaded = true;
        const chunks: { chunkIndex: number; events: IcsEvent[] }[] = [];
        snap.forEach((docSnap) => {
          const d = docSnap.data();
          chunks.push({
            chunkIndex: typeof d.chunkIndex === 'number' ? d.chunkIndex : chunks.length,
            events: Array.isArray(d.events) ? (d.events as IcsEvent[]) : [],
          });
        });
        chunks.sort((a, b) => a.chunkIndex - b.chunkIndex);
        current.icsEvents = chunks.flatMap((c) => c.events);
        emitIfReady();
      },
      (err) => {
        handleListenerError(err, OperationType.LIST, chunksPath);
      }
    )
  );

  return () => {
    unsubs.forEach((u) => u());
  };
}
