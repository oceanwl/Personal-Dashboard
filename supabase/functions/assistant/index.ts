import { GoogleGenAI } from 'npm:@google/genai@^2.4.0';

const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const ALLOWED_MODELS = new Set([
  'gemini-3.5-flash-lite',
  'gemini-helium',
  'gemini-4-hydrogen',
]);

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

async function verifySupabaseSession(
  authHeader: string | null,
  requestApiKey: string | null
): Promise<{ uid: string }> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new Error('Missing or invalid Authorization header.');
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    throw new Error('Missing access token.');
  }

  const supabaseUrl = (Deno.env.get('SUPABASE_URL') || '').trim().replace(/\/+$/, '');
  const apiKey = (
    Deno.env.get('SUPABASE_ANON_KEY') ||
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ||
    requestApiKey ||
    ''
  ).trim();

  if (!supabaseUrl || !apiKey) {
    throw new Error('SUPABASE_URL or SUPABASE_ANON_KEY is not configured.');
  }

  const resp = await fetch(`${supabaseUrl}/auth/v1/user`, {
    method: 'GET',
    headers: {
      apikey: apiKey,
      Authorization: `Bearer ${token}`,
    },
    signal: AbortSignal.timeout(10000),
  });

  if (!resp.ok) {
    throw new Error('Invalid or expired Supabase session.');
  }

  const user = (await resp.json()) as { id?: string };
  if (typeof user?.id !== 'string' || !user.id.trim()) {
    throw new Error('Unable to verify authenticated user.');
  }
  return { uid: user.id.trim() };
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
    await verifySupabaseSession(
      req.headers.get('authorization'),
      req.headers.get('apikey')
    );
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
