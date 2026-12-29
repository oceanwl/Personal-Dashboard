const JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const DEFAULT_FIREBASE_PROJECT_ID = 'sunlit-kaleidoscope-lk4jk';
const CHUNK_SIZE = 200;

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
  const padded = segment
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(segment.length / 4) * 4, '=');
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

function asStr(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asNullableStr(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function asNullableInt(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : null;
}

function asBool(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

async function upsertRows(
  supabaseUrl: string,
  serviceRoleKey: string,
  table: string,
  onConflict: string,
  rows: Record<string, unknown>[]
): Promise<void> {
  if (rows.length === 0) return;
  const endpoint = `${supabaseUrl}/rest/v1/${encodeURIComponent(table)}?on_conflict=${encodeURIComponent(onConflict)}`;
  for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
    const chunk = rows.slice(i, i + CHUNK_SIZE);
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify(chunk),
    });
    if (!resp.ok) {
      const errText = await resp.text();
      if (resp.status === 404 || /PGRST205|42P01|does not exist/i.test(errText)) {
        throw new Error(
          `Supabase table "${table}" does not exist yet. Run supabase/schema.sql in your Supabase SQL Editor first.`
        );
      }
      throw new Error(`Failed saving to "${table}" (HTTP ${resp.status}): ${errText.slice(0, 240)}`);
    }
  }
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

  let userId = '';
  try {
    const verified = await verifyFirebaseIdToken(req.headers.get('authorization'));
    userId = verified.uid;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unauthorized';
    return jsonResponse({ error: msg }, 401, corsHeaders);
  }

  const supabaseUrl = (Deno.env.get('SUPABASE_URL') || '').trim().replace(/\/+$/, '');
  const serviceRoleKey = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '').trim();
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse(
      { error: 'SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing in Supabase function environment.' },
      500,
      corsHeaders
    );
  }

  try {
    const body = asRecord(await req.json());
    const exportedAt = new Date().toISOString();

    const rawWorkstreams = asArray(body.workstreams).slice(0, 500);
    const rawIcsEvents = asArray(body.icsEvents).slice(0, 10000);
    const rawMeetingBriefs = asRecord(body.meetingBriefs);
    const expenseData = asRecord(body.expenses);
    const rawExpenseEntries = asArray(expenseData.entries).slice(0, 20000);

    const workspaceRow: Record<string, unknown> = {
      user_id: userId,
      version: asNullableStr(body.version),
      ws_idx: asNullableInt(body.wsIdx) ?? 0,
      task_idx: asNullableInt(body.taskIdx) ?? 0,
      selected_expense_month: asNullableStr(expenseData.selectedMonth),
      cal_meta: asRecord(body.calMeta),
      ics_feeds: asArray(body.icsFeeds).slice(0, 100),
      theme_cfg: asRecord(body.themeCfg),
      exported_at: exportedAt,
      updated_at: exportedAt,
    };

    const workstreamRows: Record<string, unknown>[] = [];
    const taskRows: Record<string, unknown>[] = [];
    const stepRows: Record<string, unknown>[] = [];
    const seenWsIds = new Set<string>();
    const seenTaskIds = new Set<string>();
    const seenStepIds = new Set<string>();

    rawWorkstreams.forEach((rawWs, wsOrder) => {
      const ws = asRecord(rawWs);
      const wsId = asStr(ws.id).trim();
      if (!wsId || seenWsIds.has(wsId)) return;
      seenWsIds.add(wsId);

      workstreamRows.push({
        user_id: userId,
        id: wsId,
        name: asStr(ws.name, 'Untitled Workstream'),
        deadline: asNullableStr(ws.deadline),
        priority: asStr(ws.priority, 'medium'),
        prog_override: asNullableInt(ws.progOverride),
        remarks: asStr(ws.remarks),
        archived: asBool(ws.archived, false),
        sort_order: wsOrder,
        created_at: asNullableInt(ws.createdAt),
        updated_at: asNullableInt(ws.updatedAt),
      });

      asArray(ws.tasks)
        .slice(0, 2000)
        .forEach((rawTask, taskOrder) => {
          const task = asRecord(rawTask);
          const taskId = asStr(task.id).trim();
          if (!taskId || seenTaskIds.has(taskId)) return;
          seenTaskIds.add(taskId);

          taskRows.push({
            user_id: userId,
            id: taskId,
            workstream_id: wsId,
            title: asStr(task.title, 'Untitled Task'),
            due: asNullableStr(task.due),
            status: asStr(task.status, 'not-started'),
            notes: asStr(task.notes),
            completed_open: asBool(task.completedOpen, false),
            sort_order: taskOrder,
            created_at: asNullableInt(task.createdAt),
            updated_at: asNullableInt(task.updatedAt),
          });

          asArray(task.steps)
            .slice(0, 2000)
            .forEach((rawStep, stepOrder) => {
              const step = asRecord(rawStep);
              const stepId = asStr(step.id).trim();
              if (!stepId || seenStepIds.has(stepId)) return;
              seenStepIds.add(stepId);

              stepRows.push({
                user_id: userId,
                id: stepId,
                task_id: taskId,
                workstream_id: wsId,
                title: asStr(step.title, 'Untitled Step'),
                notes: asStr(step.notes),
                color: asNullableStr(step.color),
                done: asBool(step.done, false),
                current_step: asBool(step.current, false),
                reminder: asBool(step.reminder, false),
                reminder_date: asNullableStr(step.reminderDate),
                sort_order: stepOrder,
                created_at: asNullableInt(step.createdAt),
                updated_at: asNullableInt(step.updatedAt),
              });
            });
        });
    });

    const calendarEventRows: Record<string, unknown>[] = [];
    const seenEventIds = new Set<string>();
    for (const rawEv of rawIcsEvents) {
      const ev = asRecord(rawEv);
      const id = asStr(ev.id).trim();
      const eventDate = asStr(ev.date).trim();
      if (!id || !eventDate || seenEventIds.has(id)) continue;
      seenEventIds.add(id);

      calendarEventRows.push({
        user_id: userId,
        id,
        uid: asNullableStr(ev.uid),
        title: asStr(ev.title, 'Untitled Event'),
        event_date: eventDate,
        end_date: asNullableStr(ev.endDate),
        span_days: asNullableInt(ev.spanDays),
        start_time: asNullableStr(ev.time),
        end_time: asNullableStr(ev.endTime),
        all_day: asBool(ev.allDay, false),
        location: asStr(ev.location),
        description: asStr(ev.description),
        source: asStr(ev.source),
        rrule: asNullableStr(ev.rrule),
        exdates: asArray(ev.exdates),
        rdates: asArray(ev.rdates),
        updated_at: exportedAt,
      });
    }

    const meetingBriefRows: Record<string, unknown>[] = [];
    for (const [prepKey, rawBrief] of Object.entries(rawMeetingBriefs).slice(0, 5000)) {
      const key = prepKey.trim();
      if (!key) continue;
      const brief = asRecord(rawBrief);
      meetingBriefRows.push({
        user_id: userId,
        prep_key: key,
        title: asStr(brief.title),
        date_str: asStr(brief.dateStr),
        time_str: asStr(brief.timeStr),
        cal_label: asStr(brief.calLabel),
        text: asStr(brief.text),
        updated_at: asNullableInt(brief.updatedAt),
      });
    }

    const expenseRows: Record<string, unknown>[] = [];
    const seenExpenseIds = new Set<string>();
    for (const rawEntry of rawExpenseEntries) {
      const entry = asRecord(rawEntry);
      const id = asStr(entry.id).trim();
      const entryDate = asStr(entry.date).trim();
      const amount = typeof entry.amount === 'number' && Number.isFinite(entry.amount) ? entry.amount : null;
      if (!id || !entryDate || amount === null || seenExpenseIds.has(id)) continue;
      seenExpenseIds.add(id);

      expenseRows.push({
        user_id: userId,
        id,
        entry_date: entryDate,
        amount,
        category: asStr(entry.category, 'Others'),
        remark: asStr(entry.remark),
        created_at: asNullableInt(entry.createdAt),
        updated_at: asNullableInt(entry.updatedAt),
      });
    }

    await upsertRows(supabaseUrl, serviceRoleKey, 'user_workspaces', 'user_id', [workspaceRow]);
    await upsertRows(supabaseUrl, serviceRoleKey, 'workstreams', 'user_id,id', workstreamRows);
    await upsertRows(supabaseUrl, serviceRoleKey, 'tasks', 'user_id,id', taskRows);
    await upsertRows(supabaseUrl, serviceRoleKey, 'task_steps', 'user_id,id', stepRows);
    await upsertRows(supabaseUrl, serviceRoleKey, 'calendar_events', 'user_id,id', calendarEventRows);
    await upsertRows(supabaseUrl, serviceRoleKey, 'meeting_briefs', 'user_id,prep_key', meetingBriefRows);
    await upsertRows(supabaseUrl, serviceRoleKey, 'expense_entries', 'user_id,id', expenseRows);

    return jsonResponse(
      {
        ok: true,
        exportedAt,
        counts: {
          workstreams: workstreamRows.length,
          tasks: taskRows.length,
          steps: stepRows.length,
          calendarEvents: calendarEventRows.length,
          meetingBriefs: meetingBriefRows.length,
          expenseEntries: expenseRows.length,
        },
      },
      200,
      corsHeaders
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Export failed.';
    return jsonResponse({ error: msg }, 500, corsHeaders);
  }
});
