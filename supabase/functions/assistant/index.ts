import { GoogleGenAI } from 'npm:@google/genai@^2.4.0';

const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const ALLOWED_MODELS = new Set([
  'gemini-3.5-flash-lite',
  'gemini-helium',
  'gemini-4-hydrogen',
]);
const JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const DEFAULT_FIREBASE_PROJECT_ID = 'sunlit-kaleidoscope-lk4jk';

const RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    reply: {
      type: 'string',
      description:
        'Clear, concise natural-language reply answering the user or confirming what changes were made. Use plain text with optional bullet lines and **bold** highlights.',
    },
    actions: {
      type: 'array',
      description:
        'Zero or more validated mutations to apply across Expense, Task, and Calendar tabs. Empty array when the user is only asking a question or retrieving saved data.',
      items: {
        type: 'object',
        properties: {
          type: {
            type: 'string',
            enum: [
              'add_expense',
              'update_expense',
              'delete_expense',
              'set_expense_month',
              'add_workstream',
              'update_workstream',
              'delete_workstream',
              'archive_workstream',
              'add_task',
              'update_task',
              'delete_task',
              'set_task_status',
              'add_step',
              'update_step',
              'delete_step',
              'toggle_step_done',
              'add_calendar_event',
              'update_calendar_event',
              'delete_calendar_event',
              'set_meeting_brief',
              'delete_meeting_brief',
              'toggle_calendar_visibility',
            ],
          },
          id: { type: 'string' },
          wsId: { type: 'string' },
          wsName: { type: 'string' },
          taskId: { type: 'string' },
          taskTitle: { type: 'string' },
          stepId: { type: 'string' },
          title: { type: 'string' },
          name: { type: 'string' },
          date: { type: 'string' },
          endDate: { type: 'string' },
          time: { type: 'string' },
          endTime: { type: 'string' },
          amount: { type: 'number' },
          category: {
            type: 'string',
            enum: [
              'Food & Dining',
              'Transport',
              'Groceries',
              'Shopping',
              'Bills & Utilities',
              'Entertainment',
              'Health',
              'Others',
            ],
          },
          remark: { type: 'string' },
          month: { type: 'string' },
          deadline: { type: 'string' },
          due: { type: 'string' },
          priority: { type: 'string', enum: ['critical', 'high', 'medium', 'low'] },
          status: { type: 'string', enum: ['not-started', 'in-progress', 'done'] },
          notes: { type: 'string' },
          remarks: { type: 'string' },
          progOverride: { type: 'number' },
          color: {
            type: 'string',
            enum: ['red', 'orange', 'amber', 'lime', 'green', 'teal', 'blue', 'violet', 'pink'],
          },
          done: { type: 'boolean' },
          current: { type: 'boolean' },
          reminder: { type: 'boolean' },
          reminderDate: { type: 'string' },
          archived: { type: 'boolean' },
          allDay: { type: 'boolean' },
          location: { type: 'string' },
          description: { type: 'string' },
          source: { type: 'string' },
          prepKey: { type: 'string' },
          text: { type: 'string' },
          calKey: { type: 'string' },
          enabled: { type: 'boolean' },
        },
        required: ['type'],
      },
    },
  },
  required: ['reply', 'actions'],
};

interface JwkEntry {
  kid?: string;
  kty?: string;
  n?: string;
  e?: string;
}

let cachedKeys = new Map<string, CryptoKey>();
let cachedKeysExpiresAt = 0;

function parseAllowedOrigins(): Set<string> {
  const raw = Deno.env.get('ALLOWED_ORIGINS') || '';
  return new Set(
    raw
      .split(',')
      .map((o) => o.trim().replace(/\/+$/, ''))
      .filter(Boolean)
  );
}

function buildCorsHeaders(origin: string | null): Record<string, string> {
  const allowed = parseAllowedOrigins();
  const cleanOrigin = (origin || '').replace(/\/+$/, '');
  const isLocalDev = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(cleanOrigin);
  const headers: Record<string, string> = {
    Vary: 'Origin',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, apikey, x-client-info',
  };
  if (cleanOrigin && (allowed.has(cleanOrigin) || isLocalDev)) {
    headers['Access-Control-Allow-Origin'] = cleanOrigin;
  }
  return headers;
}

function jsonResponse(
  body: Record<string, unknown>,
  status: number,
  corsHeaders: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function base64UrlToUint8Array(segment: string): Uint8Array {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(segment.length / 4) * 4, '=');
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function decodeJwtPart<T>(segment: string): T {
  const text = new TextDecoder().decode(base64UrlToUint8Array(segment));
  return JSON.parse(text) as T;
}

async function getFirebaseKeys(force = false): Promise<Map<string, CryptoKey>> {
  const now = Date.now();
  if (!force && cachedKeys.size > 0 && now < cachedKeysExpiresAt) {
    return cachedKeys;
  }
  const resp = await fetch(JWKS_URL);
  if (!resp.ok) {
    throw new Error(`Unable to fetch Firebase signing keys (HTTP ${resp.status}).`);
  }
  const cc = resp.headers.get('cache-control') || '';
  const match = cc.match(/max-age=(\d+)/i);
  const ttlSec = match ? Math.min(3600, Math.max(60, Number(match[1]))) : 300;
  const data = (await resp.json()) as { keys?: JwkEntry[] };
  const next = new Map<string, CryptoKey>();
  for (const jwk of data.keys || []) {
    if (!jwk.kid || jwk.kty !== 'RSA' || !jwk.n || !jwk.e) continue;
    const key = await crypto.subtle.importKey(
      'jwk',
      { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    );
    next.set(jwk.kid, key);
  }
  if (next.size === 0) throw new Error('No Firebase public keys returned.');
  cachedKeys = next;
  cachedKeysExpiresAt = now + ttlSec * 1000;
  return next;
}

async function verifyFirebaseIdToken(authHeader: string | null): Promise<{ uid: string }> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new Error('Missing or invalid Authorization header.');
  }
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('Malformed Firebase ID token.');

  const [headerSeg, payloadSeg, sigSeg] = parts;
  const header = decodeJwtPart<{ alg?: string; kid?: string }>(headerSeg);
  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported token signing algorithm.');
  }

  let keys = await getFirebaseKeys(false);
  let key = keys.get(header.kid);
  if (!key) {
    keys = await getFirebaseKeys(true);
    key = keys.get(header.kid);
  }
  if (!key) throw new Error('Token signing key not recognized.');

  const dataBytes = new TextEncoder().encode(`${headerSeg}.${payloadSeg}`);
  const sigBytes = base64UrlToUint8Array(sigSeg);
  const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, sigBytes, dataBytes);
  if (!valid) throw new Error('Invalid token signature.');

  const payload = decodeJwtPart<{
    iss?: string;
    aud?: string;
    exp?: number;
    iat?: number;
    sub?: string;
  }>(payloadSeg);
  const projectId = (Deno.env.get('FIREBASE_PROJECT_ID') || DEFAULT_FIREBASE_PROJECT_ID).trim();
  const nowSec = Math.floor(Date.now() / 1000);

  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('Token issuer mismatch.');
  }
  if (payload.aud !== projectId) {
    throw new Error('Token audience mismatch.');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec - 30) {
    throw new Error('Token has expired.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Token issued-at time is invalid.');
  }
  if (typeof payload.sub !== 'string' || !payload.sub.trim() || payload.sub.length > 128) {
    throw new Error('Token subject is invalid.');
  }
  return { uid: payload.sub.trim() };
}

function buildSystemInstruction(todayIso: string, timeZone?: string): string {
  return [
    'You are the built-in AI assistant for the Productivity Tools app (tabs: Expense, Task, Calendar).',
    `Current local date: ${todayIso}${timeZone ? ` (${timeZone})` : ''}.`,
    'Currency for Expense entries is SGD (S$). Positive amount = spending, negative amount = income/refund/offset.',
    'You can BOTH retrieve/summarize saved data from the provided app snapshot AND execute changes across the Expense, Task, and Calendar tabs by emitting structured items in `actions`.',
    'Rules:',
    '- Always rely strictly on the exact saved data in the snapshot when answering questions or computing totals. Never invent entries, tasks, events, or IDs.',
    '- When updating, completing, or deleting an existing item, copy its exact `id` (and `wsId` / `taskId` / `stepId` / `prepKey`) from the snapshot.',
    '- When the user asks to add a task and does not specify a workstream, choose the most relevant active workstream from the snapshot (or the active one); if none exists, emit `add_workstream` first or explain clearly.',
    '- For relative dates like "today", "tomorrow", "next Friday", or "this month", resolve them precisely against the current local date above and format as `YYYY-MM-DD` (or `YYYY-MM` for month).',
    '- For expenses, if the user specifies a refund, cashback, salary, or income, pass a **negative** `amount`. Otherwise pass a positive `amount`.',
    '- Only emit mutations in `actions` when the user asks you to make a change. For pure questions or lookups, return `actions: []`.',
    '- In `reply`, give a clear, helpful, concise answer or confirm the exact changes made. Never output raw JSON inside `reply`.',
  ].join('\n');
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('origin');
  const corsHeaders = buildCorsHeaders(origin);

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405, corsHeaders);
  }
  if (origin && !corsHeaders['Access-Control-Allow-Origin']) {
    return jsonResponse({ error: 'Origin is not permitted.' }, 403, corsHeaders);
  }

  try {
    await verifyFirebaseIdToken(req.headers.get('authorization'));
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unauthorized';
    return jsonResponse({ error: msg }, 401, corsHeaders);
  }

  const apiKey = (Deno.env.get('GEMINI_API_KEY') || '').trim();
  if (!apiKey) {
    return jsonResponse({ error: 'GEMINI_API_KEY is not configured in Supabase secrets.' }, 500, corsHeaders);
  }

  try {
    const body = (await req.json()) as Record<string, unknown>;
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    if (!message || message.length > 4000) {
      return jsonResponse({ error: 'Please enter a message (max 4,000 characters).' }, 400, corsHeaders);
    }

    const rawHistory = Array.isArray(body.history) ? body.history : [];
    const historyLines = rawHistory
      .filter(
        (m): m is { role: string; text: string } =>
          !!m && typeof m === 'object' && (m as { role?: unknown }).role !== undefined && typeof (m as { text?: unknown }).text === 'string'
      )
      .slice(-10)
      .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.text.slice(0, 1200)}`)
      .join('\n');

    const context = body.context && typeof body.context === 'object' ? body.context : {};
    const todayIso =
      typeof body.todayIso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.todayIso)
        ? body.todayIso
        : new Date().toISOString().slice(0, 10);
    const timeZone =
      typeof body.timeZone === 'string' && body.timeZone.length <= 80 ? body.timeZone : undefined;

    const promptParts = ['CURRENT APP DATA SNAPSHOT (JSON):', JSON.stringify(context)];
    if (historyLines) {
      promptParts.push('', 'RECENT CONVERSATION:', historyLines);
    }
    promptParts.push('', `USER REQUEST:\n${message}`);

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const requestedModel = typeof body.model === 'string' ? body.model.trim() : '';
    const model = ALLOWED_MODELS.has(requestedModel) ? requestedModel : DEFAULT_MODEL;

    const interaction = await ai.interactions.create({
      model,
      input: promptParts.join('\n'),
      system_instruction: buildSystemInstruction(todayIso, timeZone),
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: RESPONSE_SCHEMA,
      },
      store: false,
    });

    const raw = (interaction.output_text || '').trim();
    if (!raw) {
      return jsonResponse({ error: 'The AI returned an empty response.' }, 502, corsHeaders);
    }
    const parsed = JSON.parse(raw) as { reply?: unknown; actions?: unknown };
    const reply =
      typeof parsed.reply === 'string' && parsed.reply.trim() ? parsed.reply.trim() : 'Done.';
    const actions = Array.isArray(parsed.actions)
      ? parsed.actions.filter(
          (a) => !!a && typeof a === 'object' && !Array.isArray(a) && typeof (a as { type?: unknown }).type === 'string'
        )
      : [];

    return jsonResponse({ reply, actions, model }, 200, corsHeaders);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Assistant request failed.';
    const status = /429|RESOURCE_EXHAUSTED/i.test(msg) ? 429 : 502;
    return jsonResponse({ error: msg }, status, corsHeaders);
  }
});
