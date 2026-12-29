import { GoogleGenAI } from '@google/genai';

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
          id: { type: 'string', description: 'Target expense/event/workstream/task/step ID when updating or deleting.' },
          wsId: { type: 'string', description: 'Workstream ID for task/step actions.' },
          wsName: { type: 'string', description: 'Fallback workstream name if wsId is omitted.' },
          taskId: { type: 'string', description: 'Task ID for step/task actions.' },
          taskTitle: { type: 'string', description: 'Fallback task title if taskId is omitted.' },
          stepId: { type: 'string', description: 'Step ID for step actions.' },
          title: { type: 'string', description: 'Title for task, step, or calendar event.' },
          name: { type: 'string', description: 'Name for workstream.' },
          date: { type: 'string', description: 'ISO date YYYY-MM-DD (expense date or calendar event start date).' },
          endDate: { type: 'string', description: 'Optional ISO end date YYYY-MM-DD for all-day multi-day events.' },
          time: { type: 'string', description: 'Start time in 24h HH:MM format.' },
          endTime: { type: 'string', description: 'End time in 24h HH:MM format.' },
          amount: {
            type: 'number',
            description: 'Expense amount in SGD. Positive = spending, negative = income / refund / offset.',
          },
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
          remark: { type: 'string', description: 'Short description for expense entry.' },
          month: { type: 'string', description: 'Month key YYYY-MM for set_expense_month.' },
          deadline: { type: 'string', description: 'Workstream deadline or task due date YYYY-MM-DD.' },
          due: { type: 'string', description: 'Task due date YYYY-MM-DD.' },
          priority: { type: 'string', enum: ['critical', 'high', 'medium', 'low'] },
          status: { type: 'string', enum: ['not-started', 'in-progress', 'done'] },
          notes: { type: 'string', description: 'Notes for task or step.' },
          remarks: { type: 'string', description: 'Remarks for workstream.' },
          progOverride: { type: 'number', description: 'Manual progress override 0-100, or omit.' },
          color: {
            type: 'string',
            enum: ['red', 'orange', 'amber', 'lime', 'green', 'teal', 'blue', 'violet', 'pink'],
          },
          done: { type: 'boolean', description: 'Completion flag for step.' },
          current: { type: 'boolean', description: 'In-progress flag for step.' },
          reminder: { type: 'boolean', description: 'Whether step has a reminder.' },
          reminderDate: { type: 'string', description: 'Reminder date YYYY-MM-DD.' },
          archived: { type: 'boolean', description: 'Archived flag for workstream.' },
          allDay: { type: 'boolean', description: 'Whether calendar event is all day.' },
          location: { type: 'string', description: 'Calendar event location.' },
          description: { type: 'string', description: 'Calendar event description.' },
          source: { type: 'string', description: 'Calendar source name (default "Assistant").' },
          prepKey: { type: 'string', description: 'Meeting brief key when editing/deleting a brief.' },
          text: { type: 'string', description: 'Meeting brief text content.' },
          calKey: { type: 'string', description: 'Calendar key for visibility toggle ("__tracker__" or calendar source name).' },
          enabled: { type: 'boolean', description: 'Visibility flag for toggle_calendar_visibility.' },
        },
        required: ['type'],
      },
    },
  },
  required: ['reply', 'actions'],
};

interface HistoryMessage {
  role: 'user' | 'assistant';
  text: string;
}

export interface AssistantRequestInput {
  message: string;
  history: HistoryMessage[];
  context: Record<string, unknown>;
  todayIso: string;
  timeZone?: string;
  model?: string;
}

export interface AssistantTurnResult {
  reply: string;
  actions: Record<string, unknown>[];
  model: string;
}

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !apiKey.trim()) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey: apiKey.trim(),
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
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
    '- In `reply`, give a clear, helpful, concise answer or confirm the exact changes made (including amounts in S$, dates, names, and counts). If deleting multiple items or when an ambiguous request cannot be safely resolved, ask a quick clarifying question and return `actions: []`.',
    '- Never output raw JSON inside `reply`.',
  ].join('\n');
}

function extractRetryableStatus(err: unknown): number | null {
  if (!err || typeof err !== 'object') return null;
  const e = err as { status?: unknown; statusCode?: unknown; code?: unknown; message?: unknown };
  for (const cand of [e.status, e.statusCode, e.code]) {
    if (cand === 429 || cand === 503 || cand === 502) return Number(cand);
  }
  const msg = typeof e.message === 'string' ? e.message : '';
  if (/\b(429|503|RESOURCE_EXHAUSTED|UNAVAILABLE)\b/i.test(msg)) return 429;
  return null;
}

export async function runAssistantTurn(
  input: AssistantRequestInput
): Promise<AssistantTurnResult> {
  const ai = getClient();
  const systemInstruction = buildSystemInstruction(input.todayIso, input.timeZone);

  const historyLines = (input.history || [])
    .slice(-10)
    .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.text.slice(0, 1200)}`)
    .join('\n');

  const promptParts = [
    'CURRENT APP DATA SNAPSHOT (JSON):',
    JSON.stringify(input.context),
  ];
  if (historyLines) {
    promptParts.push('', 'RECENT CONVERSATION:', historyLines);
  }
  promptParts.push('', `USER REQUEST:\n${input.message}`);

  const fullPrompt = promptParts.join('\n');

  const requestedModel = (input.model || '').trim();
  const model = ALLOWED_MODELS.has(requestedModel) ? requestedModel : DEFAULT_MODEL;

  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const interaction = await ai.interactions.create({
        model,
        input: fullPrompt,
        system_instruction: systemInstruction,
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
        throw new Error('The AI returned an empty response.');
      }
      const parsed = JSON.parse(raw) as {
        reply?: unknown;
        actions?: unknown;
      };
      const reply =
        typeof parsed.reply === 'string' && parsed.reply.trim()
          ? parsed.reply.trim()
          : 'Done.';
      const actions = Array.isArray(parsed.actions)
        ? parsed.actions.filter(
            (a): a is Record<string, unknown> =>
              !!a && typeof a === 'object' && !Array.isArray(a) && typeof (a as { type?: unknown }).type === 'string'
          )
        : [];
      return { reply, actions, model };
    } catch (err) {
      lastErr = err;
      const retryStatus = extractRetryableStatus(err);
      if (retryStatus && attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 600));
        continue;
      }
      throw err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Assistant request failed.');
}
