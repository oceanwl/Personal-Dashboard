import 'dotenv/config';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { WebSocket, WebSocketServer } from 'ws';
import { analyzeReceiptImage, runWorkspaceAssistant } from './server/aiAssistant.ts';
import { verifyFirebaseBearerToken } from './server/firebaseAuth.ts';
import type { AssistantHistoryTurn, AssistantWorkspaceSnapshot } from './src/types/assistant.ts';

interface SyncedThemeConfig {
  mode: string;
  darkPreset: string;
  accent: string;
}

interface SyncedWorkspaceState {
  version: string;
  workstreams: unknown[];
  icsEvents: unknown[];
  calMeta: Record<string, unknown>;
  icsFeeds: unknown[];
  meetingBriefs: Record<string, unknown>;
  lastAutoSync: number | null;
  themeCfg: SyncedThemeConfig;
}

interface PersistedEnvelope {
  revision: number;
  updatedAt: number;
  state: SyncedWorkspaceState;
}

interface LiveSocket extends WebSocket {
  isAlive?: boolean;
}

const ROOT_DIR = process.cwd();
const DATA_DIR = path.resolve(ROOT_DIR, '.data');
const STATE_FILE = path.resolve(DATA_DIR, 'work-tracker-state.json');
const SEED_CANDIDATES = [
  path.resolve(ROOT_DIR, 'public', 'assets', 'aistudio', 'work-tracker-2026-12-18_0e386d1c.json'),
  path.resolve(ROOT_DIR, 'dist', 'assets', 'aistudio', 'work-tracker-2026-12-18_0e386d1c.json'),
];
const TRACKER_CAL_KEY = '__tracker__';
const DEFAULT_THEME: SyncedThemeConfig = {
  mode: 'dark',
  darkPreset: 'nordic',
  accent: 'emerald',
};

function isPlainObject(val: unknown): val is Record<string, unknown> {
  if (typeof val !== 'object' || val === null || Array.isArray(val)) return false;
  const proto = Object.getPrototypeOf(val);
  return proto === Object.prototype || proto === null;
}

function stripUnsafeKeys(val: unknown): unknown {
  if (Array.isArray(val)) {
    return val.map(stripUnsafeKeys);
  }
  if (isPlainObject(val)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      out[k] = stripUnsafeKeys(v);
    }
    return out;
  }
  return val;
}

function isDisallowedIp(ip: string): boolean {
  const cleaned = ip.trim().toLowerCase();
  if (!cleaned) return true;
  if (cleaned === '::1' || cleaned === '::' || cleaned.startsWith('fe80:') || cleaned.startsWith('fc') || cleaned.startsWith('fd')) {
    return true;
  }
  const v4 = cleaned.startsWith('::ffff:') ? cleaned.slice(7) : cleaned;
  if (net.isIPv4(v4)) {
    const parts = v4.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
  }
  return false;
}

async function assertSafeExternalUrl(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only HTTP/HTTPS calendar URLs are allowed');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === '[::1]'
  ) {
    throw new Error('Internal calendar URLs are not permitted');
  }
  if (net.isIP(host)) {
    if (isDisallowedIp(host)) throw new Error('Private IP addresses are not permitted');
    return parsed;
  }
  const resolved = await dns.lookup(host, { all: true });
  if (!resolved.length || resolved.some((r) => isDisallowedIp(r.address))) {
    throw new Error('Resolved calendar host is not permitted');
  }
  return parsed;
}

async function fetchExternalCalendar(rawUrl: string): Promise<{ body: Buffer; contentType: string }> {
  let currentUrl = rawUrl;
  for (let hop = 0; hop < 6; hop++) {
    const safeUrl = await assertSafeExternalUrl(currentUrl);
    const resp = await fetch(safeUrl.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(20000),
      headers: {
        'User-Agent': 'WorkTracker-CalendarSync/1.0',
        Accept: 'text/calendar, application/zip, text/plain, */*',
      },
    });
    if (resp.status >= 300 && resp.status < 400) {
      const loc = resp.headers.get('location');
      if (!loc) throw new Error(`Redirect (${resp.status}) missing location`);
      currentUrl = new URL(loc, safeUrl).toString();
      continue;
    }
    if (!resp.ok) {
      throw new Error(`Calendar server returned HTTP ${resp.status}`);
    }
    const contentLength = Number(resp.headers.get('content-length') || '0');
    if (contentLength > 15 * 1024 * 1024) {
      throw new Error('Calendar feed exceeds 15MB limit');
    }
    const buf = Buffer.from(await resp.arrayBuffer());
    if (buf.byteLength > 15 * 1024 * 1024) {
      throw new Error('Calendar feed exceeds 15MB limit');
    }
    const contentType = resp.headers.get('content-type') || 'text/calendar; charset=utf-8';
    return { body: buf, contentType };
  }
  throw new Error('Too many redirects fetching calendar feed');
}

function validateAndSanitizeState(raw: unknown): SyncedWorkspaceState | null {
  if (!isPlainObject(raw)) return null;
  if (!Array.isArray(raw.workstreams)) return null;

  const icsEvents = Array.isArray(raw.icsEvents) ? raw.icsEvents : [];
  const calMetaRaw = isPlainObject(raw.calMeta) ? raw.calMeta : {};
  const icsFeeds = Array.isArray(raw.icsFeeds) ? raw.icsFeeds : [];
  const meetingBriefsRaw = isPlainObject(raw.meetingBriefs) ? raw.meetingBriefs : {};
  const themeRaw = isPlainObject(raw.themeCfg) ? raw.themeCfg : {};

  const calMeta = stripUnsafeKeys(calMetaRaw) as Record<string, unknown>;
  if (!calMeta[TRACKER_CAL_KEY]) {
    calMeta[TRACKER_CAL_KEY] = { colorKey: 'coral', enabled: true };
  }

  const themeCfg: SyncedThemeConfig = {
    mode: typeof themeRaw.mode === 'string' ? themeRaw.mode : DEFAULT_THEME.mode,
    darkPreset:
      typeof themeRaw.darkPreset === 'string' ? themeRaw.darkPreset : DEFAULT_THEME.darkPreset,
    accent: typeof themeRaw.accent === 'string' ? themeRaw.accent : DEFAULT_THEME.accent,
  };

  return {
    version: typeof raw.version === 'string' ? raw.version : 'wt_v14',
    workstreams: stripUnsafeKeys(raw.workstreams) as unknown[],
    icsEvents: stripUnsafeKeys(icsEvents) as unknown[],
    calMeta,
    icsFeeds: stripUnsafeKeys(icsFeeds) as unknown[],
    meetingBriefs: stripUnsafeKeys(meetingBriefsRaw) as Record<string, unknown>,
    lastAutoSync: typeof raw.lastAutoSync === 'number' ? raw.lastAutoSync : null,
    themeCfg,
  };
}

async function readSeedSnapshot(): Promise<SyncedWorkspaceState> {
  for (const candidate of SEED_CANDIDATES) {
    if (fs.existsSync(candidate)) {
      const txt = await fsp.readFile(candidate, 'utf8');
      const parsed = JSON.parse(txt) as unknown;
      const sanitized = validateAndSanitizeState(parsed);
      if (sanitized) return sanitized;
    }
  }
  return {
    version: 'wt_v14',
    workstreams: [],
    icsEvents: [],
    calMeta: { [TRACKER_CAL_KEY]: { colorKey: 'coral', enabled: true } },
    icsFeeds: [{ id: 'default-row', name: '', url: '', enabled: true }],
    meetingBriefs: {},
    lastAutoSync: null,
    themeCfg: DEFAULT_THEME,
  };
}

async function writeEnvelopeAtomic(envelope: PersistedEnvelope): Promise<void> {
  await fsp.mkdir(DATA_DIR, { recursive: true });
  const tmpFile = `${STATE_FILE}.tmp.${process.pid}.${Date.now()}`;
  await fsp.writeFile(tmpFile, JSON.stringify(envelope), 'utf8');
  await fsp.rename(tmpFile, STATE_FILE);
}

async function loadInitialEnvelope(): Promise<PersistedEnvelope> {
  if (fs.existsSync(STATE_FILE)) {
    try {
      const txt = await fsp.readFile(STATE_FILE, 'utf8');
      const parsed = JSON.parse(txt) as Partial<PersistedEnvelope>;
      const sanitized = validateAndSanitizeState(parsed.state);
      if (sanitized) {
        return {
          revision: typeof parsed.revision === 'number' && parsed.revision >= 1 ? parsed.revision : 1,
          updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
          state: sanitized,
        };
      }
    } catch {
      // Fall back to seed snapshot if persisted state is corrupt
    }
  }

  const seeded = await readSeedSnapshot();
  const envelope: PersistedEnvelope = {
    revision: 1,
    updatedAt: Date.now(),
    state: seeded,
  };
  await writeEnvelopeAtomic(envelope);
  return envelope;
}

async function main() {
  let currentEnvelope = await loadInitialEnvelope();
  let persistQueue: Promise<void> = Promise.resolve();

  const enqueuePersist = (envelope: PersistedEnvelope): Promise<void> => {
    persistQueue = persistQueue
      .catch(() => undefined)
      .then(() => writeEnvelopeAtomic(envelope));
    return persistQueue;
  };

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '12mb' }));
  app.use(express.text({ type: 'text/plain', limit: '12mb' }));

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  const broadcastState = (originClientId: string, envelope: PersistedEnvelope) => {
    const payload = JSON.stringify({
      type: 'state:updated',
      revision: envelope.revision,
      updatedAt: envelope.updatedAt,
      originClientId,
      state: envelope.state,
    });
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(payload);
      }
    }
  };

  httpServer.on('upgrade', (req, socket, head) => {
    try {
      const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      if (reqUrl.pathname !== '/ws/sync') {
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (ws: LiveSocket) => {
    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });

    ws.send(
      JSON.stringify({
        type: 'hello',
        revision: currentEnvelope.revision,
        updatedAt: currentEnvelope.updatedAt,
      })
    );

    ws.on('message', (rawMsg) => {
      try {
        const msg = JSON.parse(String(rawMsg)) as { type?: string };
        if (msg.type === 'ping') {
          ws.send(
            JSON.stringify({
              type: 'pong',
              revision: currentEnvelope.revision,
              updatedAt: currentEnvelope.updatedAt,
            })
          );
        }
      } catch {
        // ignore malformed messages
      }
    });
  });

  const heartbeatTimer = setInterval(() => {
    for (const client of wss.clients) {
      const live = client as LiveSocket;
      if (live.isAlive === false) {
        live.terminate();
        continue;
      }
      live.isAlive = false;
      live.ping();
    }
  }, 25000);
  heartbeatTimer.unref();

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      revision: currentEnvelope.revision,
      updatedAt: currentEnvelope.updatedAt,
    });
  });

  app.get('/api/sync/state', (req: Request, res: Response) => {
    const sinceParam = req.query.sinceRevision;
    const sinceRevision = typeof sinceParam === 'string' ? Number(sinceParam) : NaN;
    if (Number.isFinite(sinceRevision) && sinceRevision === currentEnvelope.revision) {
      res.json({
        unchanged: true,
        revision: currentEnvelope.revision,
        updatedAt: currentEnvelope.updatedAt,
      });
      return;
    }
    res.json({
      unchanged: false,
      revision: currentEnvelope.revision,
      updatedAt: currentEnvelope.updatedAt,
      state: currentEnvelope.state,
    });
  });

  const handleSaveState = async (req: Request, res: Response) => {
    try {
      let body: unknown = req.body;
      if (typeof body === 'string') {
        body = JSON.parse(body) as unknown;
      }
      if (!isPlainObject(body)) {
        res.status(400).json({ error: 'Invalid sync payload' });
        return;
      }
      const sanitized = validateAndSanitizeState(body.state);
      if (!sanitized) {
        res.status(400).json({ error: 'Invalid workspace state structure' });
        return;
      }
      const clientId =
        typeof body.clientId === 'string' && body.clientId.length <= 128
          ? body.clientId
          : 'unknown-client';

      const nextEnvelope: PersistedEnvelope = {
        revision: currentEnvelope.revision + 1,
        updatedAt: Date.now(),
        state: sanitized,
      };
      currentEnvelope = nextEnvelope;
      await enqueuePersist(nextEnvelope);
      broadcastState(clientId, nextEnvelope);

      res.json({
        ok: true,
        revision: nextEnvelope.revision,
        updatedAt: nextEnvelope.updatedAt,
      });
    } catch {
      res.status(400).json({ error: 'Unable to parse sync request' });
    }
  };

  app.put('/api/sync/state', handleSaveState);
  app.post('/api/sync/state', handleSaveState);

  app.post('/api/sync/reset', async (req: Request, res: Response) => {
    const body = isPlainObject(req.body) ? req.body : {};
    const clientId =
      typeof body.clientId === 'string' && body.clientId.length <= 128
        ? body.clientId
        : 'reset';
    const seeded = await readSeedSnapshot();
    const nextEnvelope: PersistedEnvelope = {
      revision: currentEnvelope.revision + 1,
      updatedAt: Date.now(),
      state: seeded,
    };
    currentEnvelope = nextEnvelope;
    await enqueuePersist(nextEnvelope);
    broadcastState(clientId, nextEnvelope);

    res.json({
      ok: true,
      revision: nextEnvelope.revision,
      updatedAt: nextEnvelope.updatedAt,
      state: nextEnvelope.state,
    });
  });

  app.post('/api/ics-proxy', async (req: Request, res: Response) => {
    try {
      const body = isPlainObject(req.body) ? req.body : {};
      const urlStr = typeof body.url === 'string' ? body.url.trim() : '';
      if (!urlStr || urlStr.length > 2048) {
        res.status(400).json({ error: 'Valid calendar URL is required' });
        return;
      }
      const { body: payload, contentType } = await fetchExternalCalendar(urlStr);
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'no-store');
      res.send(payload);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to fetch external calendar';
      res.status(502).json({ error: message });
    }
  });

  app.post('/api/assistant', async (req: Request, res: Response) => {
    try {
      const verifiedUser = await verifyFirebaseBearerToken(req.headers.authorization);
      if (!verifiedUser) {
        res.status(401).json({ error: 'Please sign in to use the AI assistant.' });
        return;
      }

      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({
          error: 'AI service key is not configured on the server yet.',
        });
        return;
      }

      if (!isPlainObject(req.body)) {
        res.status(400).json({ error: 'Invalid assistant request payload.' });
        return;
      }

      const rawMessage = typeof req.body.message === 'string' ? req.body.message.trim() : '';
      if (!rawMessage || rawMessage.length > 4000) {
        res.status(400).json({ error: 'Message must be between 1 and 4000 characters.' });
        return;
      }

      const rawHistory = Array.isArray(req.body.history) ? req.body.history : [];
      const history: AssistantHistoryTurn[] = rawHistory
        .slice(-10)
        .filter(
          (item): item is AssistantHistoryTurn =>
            isPlainObject(item) &&
            (item.role === 'user' || item.role === 'assistant') &&
            typeof item.text === 'string'
        )
        .map((item) => ({
          role: item.role,
          text: item.text.slice(0, 1200),
        }));

      const rawSnapshot = stripUnsafeKeys(req.body.snapshot);
      if (!isPlainObject(rawSnapshot) || !Array.isArray(rawSnapshot.workstreams) || !isPlainObject(rawSnapshot.expenses)) {
        res.status(400).json({ error: 'Valid workspace snapshot is required.' });
        return;
      }

      const result = await runWorkspaceAssistant({
        message: rawMessage,
        history,
        snapshot: rawSnapshot as unknown as AssistantWorkspaceSnapshot,
      });

      res.setHeader('Cache-Control', 'no-store');
      res.json(result);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to process your request right now.';
      console.error('Assistant route error:', message);
      res.status(502).json({ error: message });
    }
  });

  const ALLOWED_RECEIPT_MIME_TYPES = new Set([
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/webp',
    'image/heic',
    'image/heif',
  ]);

  app.post('/api/receipt-scan', async (req: Request, res: Response) => {
    try {
      const verifiedUser = await verifyFirebaseBearerToken(req.headers.authorization);
      if (!verifiedUser) {
        res.status(401).json({ error: 'Please sign in to scan receipts.' });
        return;
      }

      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({
          error: 'AI service key is not configured on the server yet.',
        });
        return;
      }

      if (!isPlainObject(req.body)) {
        res.status(400).json({ error: 'Invalid receipt scan payload.' });
        return;
      }

      const rawBase64 = typeof req.body.imageBase64 === 'string' ? req.body.imageBase64.trim() : '';
      const cleanedBase64 = rawBase64.replace(/^data:image\/[a-z0-9.+-]+;base64,/i, '');
      if (!cleanedBase64 || cleanedBase64.length > 8_500_000) {
        res.status(400).json({ error: 'Receipt image is missing or exceeds maximum size.' });
        return;
      }

      const rawMime =
        typeof req.body.mimeType === 'string' ? req.body.mimeType.trim().toLowerCase() : 'image/jpeg';
      const normalizedMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
      if (!ALLOWED_RECEIPT_MIME_TYPES.has(rawMime)) {
        res.status(400).json({ error: 'Unsupported receipt image format.' });
        return;
      }

      const result = await analyzeReceiptImage({
        imageBase64: cleanedBase64,
        mimeType: normalizedMime,
      });

      res.setHeader('Cache-Control', 'no-store');
      res.json(result);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to read receipt photo right now.';
      console.error('Receipt scan route error:', message);
      res.status(502).json({ error: message });
    }
  });

  app.use((err: Error & { status?: number; type?: string }, _req: Request, res: Response, next: NextFunction) => {
    if (err?.type === 'entity.too.large' || err?.status === 413) {
      res.status(413).json({ error: 'Workspace payload exceeds maximum sync limit' });
      return;
    }
    if (err instanceof SyntaxError) {
      res.status(400).json({ error: 'Malformed JSON body' });
      return;
    }
    next(err);
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer } = await import('vite');
    const vite = await createServer({
      plugins: [
        {
          name: 'disable-hmr-client-ws',
          apply: 'serve',
          transform(code, id) {
            if (id.includes('/vite/dist/client/client.mjs') || id.endsWith('/@vite/client')) {
              return {
                code: code.replace(
                  /const transport = normalizeModuleRunnerTransport\(\(\(\) => \{[\s\S]*?\}\)\(\)\);/,
                  'const transport = { async connect() {}, async disconnect() {}, async send() {}, async invoke() {} }; /* HMR WebSocket disabled in middleware mode */'
                ),
                map: null,
              };
            }
            return null;
          },
        },
      ],
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('*', (req: Request, res: Response) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Work Tracker sync server listening on port ${port}`);
  });
}

main().catch((err) => {
  console.error('Failed to start Work Tracker server:', err);
  process.exit(1);
});
