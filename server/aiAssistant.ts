import { GoogleGenAI } from '@google/genai';
import crypto from 'node:crypto';
import type {
  AssistantAction,
  AssistantApiResponse,
  AssistantHistoryTurn,
  AssistantWorkspaceSnapshot,
} from '../src/types/assistant.ts';
import type { ExpenseCategory } from '../src/types/expense.ts';
import type { PriorityLevel, StepColor, TaskStatus } from '../src/types/tracker.ts';
import {
  inferExpenseCategory,
  isValidDateIso,
  isValidExpenseCategory,
  round2,
} from '../src/utils/expense.ts';

const MODEL = 'gemini-helium';
const EXPENSE_CATEGORY_LIST: ExpenseCategory[] = [
  'Food & Dining',
  'Transport',
  'Groceries',
  'Shopping',
  'Bills & Utilities',
  'Entertainment',
  'Health',
  'Others',
];

let cachedAi: GoogleGenAI | null = null;
function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  if (!cachedAi) {
    cachedAi = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedAi;
}

function makeActionId(): string {
  return `act_${crypto.randomBytes(5).toString('hex')}`;
}

function norm(s: unknown): string {
  return String(s ?? '').trim().toLowerCase();
}

function asStr(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

function asBool(v: unknown): boolean | undefined {
  return typeof v === 'boolean' ? v : undefined;
}

function parseSgdAmount(v: unknown): number | null {
  let raw: number;
  if (typeof v === 'number') {
    raw = v;
  } else if (typeof v === 'string') {
    const cleaned = v.trim().replace(/^(?:sgd|s\$|\$)\s*/i, '').replace(/,/g, '');
    if (!cleaned) return null;
    raw = Number(cleaned);
  } else {
    return null;
  }
  if (!Number.isFinite(raw)) return null;
  const rounded = round2(raw);
  return rounded === 0 ? null : rounded;
}

// ── Exact server-side retrieval over the authenticated user's snapshot ────────
function executeQueryTasks(
  snapshot: AssistantWorkspaceSnapshot,
  args: Record<string, unknown>
) {
  const query = norm(args.query);
  const status = norm(args.status);
  const priority = norm(args.priority);
  const includeArchived = Boolean(args.includeArchived);
  const dueFilter = norm(args.dueFilter);
  const today = snapshot.todayIso;

  const weekLaterDate = new Date(`${today}T12:00:00Z`);
  weekLaterDate.setUTCDate(weekLaterDate.getUTCDate() + 7);
  const weekLaterIso = weekLaterDate.toISOString().slice(0, 10);

  const matches: Array<Record<string, unknown>> = [];
  for (const ws of snapshot.workstreams) {
    if (!includeArchived && ws.archived) continue;
    if (priority && ws.priority !== priority) continue;
    const wsHay = `${ws.name} ${ws.remarks}`.toLowerCase();

    for (const t of ws.tasks) {
      if (status && t.status !== status) continue;
      if (dueFilter === 'overdue' && (!t.due || t.due >= today || t.status === 'done')) continue;
      if (dueFilter === 'today' && t.due !== today) continue;
      if (dueFilter === 'week' && (!t.due || t.due < today || t.due > weekLaterIso)) continue;
      if (dueFilter === 'nodate' && t.due) continue;

      const stepHay = t.steps
        .map((s) => `${s.title} ${s.notes} ${s.reminderDate || ''}`)
        .join(' ')
        .toLowerCase();
      const hay = `${wsHay} ${t.title} ${t.notes} ${stepHay}`.toLowerCase();
      if (query && !hay.includes(query)) continue;

      matches.push({
        workstreamId: ws.id,
        workstreamName: ws.name,
        workstreamPriority: ws.priority,
        workstreamDeadline: ws.deadline,
        taskId: t.id,
        title: t.title,
        due: t.due,
        status: t.status,
        notes: t.notes,
        steps: t.steps.map((s) => ({
          id: s.id,
          title: s.title,
          done: s.done,
          current: s.current,
          reminder: s.reminder,
          reminderDate: s.reminderDate,
          notes: s.notes,
        })),
      });
    }
  }

  return {
    todayIso: today,
    totalWorkstreams: snapshot.workstreams.length,
    workstreamNames: snapshot.workstreams.map((w) => ({
      id: w.id,
      name: w.name,
      priority: w.priority,
      archived: w.archived,
      taskCount: w.tasks.length,
    })),
    matchedTaskCount: matches.length,
    tasks: matches.slice(0, 60),
  };
}

function executeQueryCalendar(
  snapshot: AssistantWorkspaceSnapshot,
  args: Record<string, unknown>
) {
  const query = norm(args.query);
  const startDate = asStr(args.startDate).trim();
  const endDate = asStr(args.endDate).trim();
  const source = norm(args.source);

  const filtered = snapshot.calendarEvents.filter((ev) => {
    if (startDate && ev.date < startDate) return false;
    if (endDate && ev.date > endDate) return false;
    if (source && !norm(ev.source).includes(source)) return false;
    if (query) {
      const hay = `${ev.title} ${ev.location} ${ev.description} ${ev.source}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  filtered.sort((a, b) => a.date.localeCompare(b.date) || (a.time || '').localeCompare(b.time || ''));

  return {
    todayIso: snapshot.todayIso,
    matchedEventCount: filtered.length,
    events: filtered.slice(0, 60),
  };
}

function executeQueryMeetingBriefs(
  snapshot: AssistantWorkspaceSnapshot,
  args: Record<string, unknown>
) {
  const query = norm(args.query);
  const filtered = snapshot.meetingBriefs.filter((b) => {
    if (!query) return true;
    const hay = `${b.title} ${b.text} ${b.calLabel} ${b.dateStr}`.toLowerCase();
    return hay.includes(query);
  });
  filtered.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  return {
    matchedCount: filtered.length,
    briefs: filtered.slice(0, 30),
  };
}

function executeQueryExpenses(
  snapshot: AssistantWorkspaceSnapshot,
  args: Record<string, unknown>
) {
  const monthArg = asStr(args.month).trim();
  const categoryFilter = norm(args.category);
  const typeFilter = norm(args.type); // 'spending' | 'income'
  const query = norm(args.query);

  const monthFiltered = snapshot.expenses.entries.filter((e) => {
    if (monthArg && !e.date.startsWith(`${monthArg}-`)) return false;
    return true;
  });

  let totalSpending = 0;
  let totalIncome = 0;
  const catTotals: Record<string, number> = {};

  for (const e of monthFiltered) {
    if (e.amount > 0) {
      totalSpending += e.amount;
      catTotals[e.category] = Math.round(((catTotals[e.category] || 0) + e.amount) * 100) / 100;
    } else if (e.amount < 0) {
      totalIncome += Math.abs(e.amount);
    }
  }

  totalSpending = Math.round(totalSpending * 100) / 100;
  totalIncome = Math.round(totalIncome * 100) / 100;
  const netTotal = Math.round((totalSpending - totalIncome) * 100) / 100;

  const matched = monthFiltered.filter((e) => {
    if (categoryFilter && !norm(e.category).includes(categoryFilter)) return false;
    if (typeFilter === 'spending' && e.amount <= 0) return false;
    if (typeFilter === 'income' && e.amount >= 0) return false;
    if (query) {
      const hay = `${e.date} ${e.category} ${e.remark} ${e.amount}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  matched.sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || 0) - (a.createdAt || 0));

  const categoryBreakdown = Object.entries(catTotals)
    .map(([category, amount]) => ({
      category,
      amount,
      percent: totalSpending > 0 ? Math.round((amount / totalSpending) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  return {
    currency: 'SGD',
    selectedMonth: snapshot.expenses.selectedMonth,
    queriedMonth: monthArg || 'all',
    grossSpendingSgd: totalSpending,
    incomeOffsetSgd: totalIncome,
    netTotalSgd: netTotal,
    categoryBreakdown,
    matchedCount: matched.length,
    entries: matched.slice(0, 80),
  };
}

// ── Generic Interactions API tool-calling loop (stateless store: false) ──────
type ToolDef = Record<string, unknown>;
type ToolExecutor = (name: string, args: Record<string, unknown>) => Promise<unknown> | unknown;

interface RawStep {
  type?: string;
  id?: string;
  name?: string;
  arguments?: Record<string, unknown>;
  [key: string]: unknown;
}

async function runAgentLoop(params: {
  ai: GoogleGenAI;
  systemInstruction: string;
  userPrompt: string;
  history?: AssistantHistoryTurn[];
  tools: ToolDef[];
  executeTool: ToolExecutor;
  maxTurns?: number;
}): Promise<string> {
  const { ai, systemInstruction, userPrompt, history = [], tools, executeTool, maxTurns = 4 } = params;

  const historyLines =
    history.length > 0
      ? history
          .slice(-8)
          .map((h) => `${h.role === 'user' ? 'User' : 'Assistant'}: ${h.text.slice(0, 600)}`)
          .join('\n')
      : '';

  const initialText = historyLines
    ? `Recent conversation:\n${historyLines}\n\nCurrent user request:\n${userPrompt}`
    : userPrompt;

  const inputChain: Array<Record<string, unknown>> = [
    { type: 'user_input', content: [{ type: 'text', text: initialText }] },
  ];

  let lastText = '';
  for (let turn = 0; turn < maxTurns; turn++) {
    const reqPayload = {
      model: MODEL,
      system_instruction: systemInstruction,
      input: inputChain,
      tools,
      store: false,
      generation_config: { thinking_level: 'low' },
    };
    const interaction = await ai.interactions.create(
      reqPayload as unknown as Parameters<GoogleGenAI['interactions']['create']>[0]
    );

    const steps = ((interaction as unknown as { steps?: RawStep[] }).steps ?? []) as RawStep[];
    const outputText = (interaction as unknown as { output_text?: string }).output_text;
    if (typeof outputText === 'string' && outputText.trim()) {
      lastText = outputText.trim();
    } else {
      const fallbackParts: string[] = [];
      for (const step of steps) {
        if (step.type !== 'model_output' || !Array.isArray(step.content)) continue;
        for (const part of step.content) {
          if (part && typeof part === 'object' && (part as { type?: string }).type === 'text') {
            const t = (part as { text?: unknown }).text;
            if (typeof t === 'string' && t.trim()) fallbackParts.push(t.trim());
          }
        }
      }
      if (fallbackParts.length > 0) {
        lastText = fallbackParts.join('\n').trim();
      }
    }

    const calls = steps.filter((s) => s.type === 'function_call' && typeof s.name === 'string');
    if (calls.length === 0) {
      return lastText;
    }

    for (const s of steps) {
      inputChain.push(s);
    }

    const results = await Promise.all(
      calls.map(async (call) => {
        const args =
          call.arguments && typeof call.arguments === 'object' ? call.arguments : {};
        let output: unknown;
        let isError = false;
        try {
          output = await executeTool(call.name!, args);
          if (
            output &&
            typeof output === 'object' &&
            'error' in output &&
            typeof (output as { error?: unknown }).error === 'string'
          ) {
            isError = true;
          }
        } catch (err) {
          isError = true;
          output = { error: err instanceof Error ? err.message : 'Tool execution error' };
        }
        return {
          type: 'function_result',
          call_id: call.id,
          name: call.name,
          ...(isError ? { is_error: true } : {}),
          result: JSON.stringify(output),
        };
      })
    );

    for (const r of results) {
      inputChain.push(r);
    }
  }

  return lastText || 'Done.';
}

// ── Specialist Agent 1: Task Agent ───────────────────────────────────────────
async function runTaskAgent(
  ai: GoogleGenAI,
  instruction: string,
  snapshot: AssistantWorkspaceSnapshot,
  actionsOut: AssistantAction[]
): Promise<string> {
  const compactWs = snapshot.workstreams.map((w) => ({
    id: w.id,
    name: w.name,
    priority: w.priority,
    deadline: w.deadline,
    archived: w.archived,
    tasks: w.tasks.map((t) => ({
      id: t.id,
      title: t.title,
      due: t.due,
      status: t.status,
      steps: t.steps.map((s) => ({
        id: s.id,
        title: s.title,
        done: s.done,
        reminderDate: s.reminderDate,
      })),
    })),
  }));

  const tools: ToolDef[] = [
    {
      type: 'function',
      name: 'create_workstream',
      description: 'Create a new workstream.',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          deadline: { type: 'string', description: 'YYYY-MM-DD or empty string' },
          priority: { type: 'string', enum: ['critical', 'high', 'medium', 'low'] },
          remarks: { type: 'string' },
        },
        required: ['name'],
      },
    },
    {
      type: 'function',
      name: 'update_workstream',
      description: 'Update an existing workstream.',
      parameters: {
        type: 'object',
        properties: {
          workstreamId: { type: 'string' },
          workstreamName: { type: 'string' },
          name: { type: 'string' },
          deadline: { type: 'string' },
          priority: { type: 'string', enum: ['critical', 'high', 'medium', 'low'] },
          remarks: { type: 'string' },
          archived: { type: 'boolean' },
        },
      },
    },
    {
      type: 'function',
      name: 'delete_workstream',
      description: 'Delete a workstream (destructive; user must confirm).',
      parameters: {
        type: 'object',
        properties: {
          workstreamId: { type: 'string' },
          workstreamName: { type: 'string' },
        },
      },
    },
    {
      type: 'function',
      name: 'create_task',
      description: 'Create a task inside a workstream (creates workstream if missing).',
      parameters: {
        type: 'object',
        properties: {
          workstreamId: { type: 'string' },
          workstreamName: { type: 'string' },
          title: { type: 'string' },
          due: { type: 'string', description: 'YYYY-MM-DD' },
          status: { type: 'string', enum: ['not-started', 'in-progress', 'done'] },
          notes: { type: 'string' },
        },
        required: ['title'],
      },
    },
    {
      type: 'function',
      name: 'update_task',
      description: 'Update an existing task title, due date, status, or notes.',
      parameters: {
        type: 'object',
        properties: {
          workstreamId: { type: 'string' },
          workstreamName: { type: 'string' },
          taskId: { type: 'string' },
          taskTitle: { type: 'string' },
          title: { type: 'string' },
          due: { type: 'string' },
          status: { type: 'string', enum: ['not-started', 'in-progress', 'done'] },
          notes: { type: 'string' },
        },
      },
    },
    {
      type: 'function',
      name: 'delete_task',
      description: 'Delete a task (destructive; user must confirm).',
      parameters: {
        type: 'object',
        properties: {
          workstreamId: { type: 'string' },
          workstreamName: { type: 'string' },
          taskId: { type: 'string' },
          taskTitle: { type: 'string' },
        },
      },
    },
    {
      type: 'function',
      name: 'create_step',
      description: 'Add a checklist step (optionally with a reminder date) to a task.',
      parameters: {
        type: 'object',
        properties: {
          workstreamId: { type: 'string' },
          workstreamName: { type: 'string' },
          taskId: { type: 'string' },
          taskTitle: { type: 'string' },
          title: { type: 'string' },
          notes: { type: 'string' },
          reminder: { type: 'boolean' },
          reminderDate: { type: 'string', description: 'YYYY-MM-DD' },
          current: { type: 'boolean' },
          color: { type: 'string' },
        },
        required: ['title'],
      },
    },
    {
      type: 'function',
      name: 'update_step',
      description: 'Update a step (mark done, change notes/reminder/title).',
      parameters: {
        type: 'object',
        properties: {
          workstreamId: { type: 'string' },
          workstreamName: { type: 'string' },
          taskId: { type: 'string' },
          taskTitle: { type: 'string' },
          stepId: { type: 'string' },
          stepTitle: { type: 'string' },
          title: { type: 'string' },
          notes: { type: 'string' },
          done: { type: 'boolean' },
          current: { type: 'boolean' },
          reminder: { type: 'boolean' },
          reminderDate: { type: 'string' },
        },
      },
    },
    {
      type: 'function',
      name: 'delete_step',
      description: 'Delete a step from a task (destructive; user must confirm).',
      parameters: {
        type: 'object',
        properties: {
          workstreamId: { type: 'string' },
          workstreamName: { type: 'string' },
          taskId: { type: 'string' },
          taskTitle: { type: 'string' },
          stepId: { type: 'string' },
          stepTitle: { type: 'string' },
        },
      },
    },
  ];

  const systemInstruction = `You are the Task Agent for a personal Work Tracker. Today is ${snapshot.todayIso} (${snapshot.timezone}).
Use the provided tools to queue precise edits for workstreams, tasks, and steps. Always prefer exact existing IDs from the snapshot below. Resolve relative dates (today, tomorrow, next Friday) to YYYY-MM-DD.
Current workstreams JSON:
${JSON.stringify(compactWs).slice(0, 28000)}
When finished calling tools, return a concise 1-2 sentence confirmation of the queued Task edits.`;

  return runAgentLoop({
    ai,
    systemInstruction,
    userPrompt: instruction,
    tools,
    maxTurns: 3,
    executeTool: (name, args) => {
      const id = makeActionId();
      switch (name) {
        case 'create_workstream': {
          const wsName = asStr(args.name).trim();
          actionsOut.push({
            id,
            domain: 'task',
            kind: 'create_workstream',
            summary: `Create workstream "${wsName}"`,
            payload: {
              name: wsName,
              deadline: asStr(args.deadline) || undefined,
              priority: (args.priority as PriorityLevel) || 'medium',
              remarks: asStr(args.remarks) || undefined,
            },
          });
          return { queued: true, id };
        }
        case 'update_workstream': {
          const target = asStr(args.workstreamName) || asStr(args.workstreamId);
          actionsOut.push({
            id,
            domain: 'task',
            kind: 'update_workstream',
            summary: `Update workstream "${target}"`,
            payload: {
              workstreamId: asStr(args.workstreamId) || undefined,
              workstreamName: asStr(args.workstreamName) || undefined,
              name: asStr(args.name) || undefined,
              deadline: args.deadline !== undefined ? asStr(args.deadline) : undefined,
              priority: (args.priority as PriorityLevel) || undefined,
              remarks: args.remarks !== undefined ? asStr(args.remarks) : undefined,
              archived: asBool(args.archived),
            },
          });
          return { queued: true, id };
        }
        case 'delete_workstream': {
          const target = asStr(args.workstreamName) || asStr(args.workstreamId);
          actionsOut.push({
            id,
            domain: 'task',
            kind: 'delete_workstream',
            summary: `Delete workstream "${target}"`,
            destructive: true,
            payload: {
              workstreamId: asStr(args.workstreamId) || undefined,
              workstreamName: asStr(args.workstreamName) || undefined,
            },
          });
          return { queued: true, id, requiresApproval: true };
        }
        case 'create_task': {
          const title = asStr(args.title).trim();
          const ws = asStr(args.workstreamName);
          actionsOut.push({
            id,
            domain: 'task',
            kind: 'create_task',
            summary: `Create task "${title}"${ws ? ` in ${ws}` : ''}${args.due ? ` (due ${args.due})` : ''}`,
            payload: {
              workstreamId: asStr(args.workstreamId) || undefined,
              workstreamName: ws || undefined,
              title,
              due: asStr(args.due) || undefined,
              status: (args.status as TaskStatus) || undefined,
              notes: asStr(args.notes) || undefined,
            },
          });
          return { queued: true, id };
        }
        case 'update_task': {
          const target = asStr(args.taskTitle) || asStr(args.taskId);
          const status = args.status ? ` → ${String(args.status)}` : '';
          const due = args.due ? ` (due ${String(args.due)})` : '';
          actionsOut.push({
            id,
            domain: 'task',
            kind: 'update_task',
            summary: `Update task "${target}"${status}${due}`,
            payload: {
              workstreamId: asStr(args.workstreamId) || undefined,
              workstreamName: asStr(args.workstreamName) || undefined,
              taskId: asStr(args.taskId) || undefined,
              taskTitle: asStr(args.taskTitle) || undefined,
              title: asStr(args.title) || undefined,
              due: args.due !== undefined ? asStr(args.due) : undefined,
              status: (args.status as TaskStatus) || undefined,
              notes: args.notes !== undefined ? asStr(args.notes) : undefined,
            },
          });
          return { queued: true, id };
        }
        case 'delete_task': {
          const target = asStr(args.taskTitle) || asStr(args.taskId);
          actionsOut.push({
            id,
            domain: 'task',
            kind: 'delete_task',
            summary: `Delete task "${target}"`,
            destructive: true,
            payload: {
              workstreamId: asStr(args.workstreamId) || undefined,
              workstreamName: asStr(args.workstreamName) || undefined,
              taskId: asStr(args.taskId) || undefined,
              taskTitle: asStr(args.taskTitle) || undefined,
            },
          });
          return { queued: true, id, requiresApproval: true };
        }
        case 'create_step': {
          const title = asStr(args.title).trim();
          const tName = asStr(args.taskTitle) || asStr(args.taskId);
          actionsOut.push({
            id,
            domain: 'task',
            kind: 'create_step',
            summary: `Add step "${title}" to "${tName}"`,
            payload: {
              workstreamId: asStr(args.workstreamId) || undefined,
              workstreamName: asStr(args.workstreamName) || undefined,
              taskId: asStr(args.taskId) || undefined,
              taskTitle: asStr(args.taskTitle) || undefined,
              title,
              notes: asStr(args.notes) || undefined,
              reminder: asBool(args.reminder),
              reminderDate: asStr(args.reminderDate) || null,
              current: asBool(args.current),
              color: (asStr(args.color) || null) as StepColor,
            },
          });
          return { queued: true, id };
        }
        case 'update_step': {
          const target = asStr(args.stepTitle) || asStr(args.stepId);
          actionsOut.push({
            id,
            domain: 'task',
            kind: 'update_step',
            summary: `Update step "${target}"${args.done === true ? ' (mark done)' : ''}`,
            payload: {
              workstreamId: asStr(args.workstreamId) || undefined,
              workstreamName: asStr(args.workstreamName) || undefined,
              taskId: asStr(args.taskId) || undefined,
              taskTitle: asStr(args.taskTitle) || undefined,
              stepId: asStr(args.stepId) || undefined,
              stepTitle: asStr(args.stepTitle) || undefined,
              title: asStr(args.title) || undefined,
              notes: args.notes !== undefined ? asStr(args.notes) : undefined,
              done: asBool(args.done),
              current: asBool(args.current),
              reminder: asBool(args.reminder),
              reminderDate:
                args.reminderDate !== undefined ? asStr(args.reminderDate) || null : undefined,
            },
          });
          return { queued: true, id };
        }
        case 'delete_step': {
          const target = asStr(args.stepTitle) || asStr(args.stepId);
          actionsOut.push({
            id,
            domain: 'task',
            kind: 'delete_step',
            summary: `Delete step "${target}"`,
            destructive: true,
            payload: {
              workstreamId: asStr(args.workstreamId) || undefined,
              workstreamName: asStr(args.workstreamName) || undefined,
              taskId: asStr(args.taskId) || undefined,
              taskTitle: asStr(args.taskTitle) || undefined,
              stepId: asStr(args.stepId) || undefined,
              stepTitle: asStr(args.stepTitle) || undefined,
            },
          });
          return { queued: true, id, requiresApproval: true };
        }
        default:
          return { error: `Unknown tool ${name}` };
      }
    },
  });
}

// ── Specialist Agent 2: Calendar Agent ───────────────────────────────────────
async function runCalendarAgent(
  ai: GoogleGenAI,
  instruction: string,
  snapshot: AssistantWorkspaceSnapshot,
  actionsOut: AssistantAction[]
): Promise<string> {
  const compactEvents = snapshot.calendarEvents.slice(0, 120).map((e) => ({
    id: e.id,
    title: e.title,
    date: e.date,
    time: e.time,
    endTime: e.endTime,
    source: e.source,
    location: e.location,
  }));
  const compactBriefs = snapshot.meetingBriefs.slice(0, 40).map((b) => ({
    key: b.key,
    title: b.title,
    dateStr: b.dateStr,
  }));

  const tools: ToolDef[] = [
    {
      type: 'function',
      name: 'create_calendar_event',
      description: 'Create a new calendar event.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          date: { type: 'string', description: 'YYYY-MM-DD' },
          endDate: { type: 'string', description: 'YYYY-MM-DD for multi-day events' },
          time: { type: 'string', description: '24h HH:MM' },
          endTime: { type: 'string', description: '24h HH:MM' },
          allDay: { type: 'boolean' },
          location: { type: 'string' },
          description: { type: 'string' },
          source: { type: 'string', description: 'Calendar label, default Personal' },
        },
        required: ['title', 'date'],
      },
    },
    {
      type: 'function',
      name: 'update_calendar_event',
      description: 'Modify an existing calendar event.',
      parameters: {
        type: 'object',
        properties: {
          eventId: { type: 'string' },
          eventTitle: { type: 'string' },
          title: { type: 'string' },
          date: { type: 'string' },
          endDate: { type: 'string' },
          time: { type: 'string' },
          endTime: { type: 'string' },
          allDay: { type: 'boolean' },
          location: { type: 'string' },
          description: { type: 'string' },
        },
      },
    },
    {
      type: 'function',
      name: 'delete_calendar_event',
      description: 'Delete a calendar event (destructive; user must confirm).',
      parameters: {
        type: 'object',
        properties: {
          eventId: { type: 'string' },
          eventTitle: { type: 'string' },
        },
      },
    },
    {
      type: 'function',
      name: 'save_meeting_brief',
      description: 'Create or update meeting brief notes for an event.',
      parameters: {
        type: 'object',
        properties: {
          briefKey: { type: 'string' },
          title: { type: 'string' },
          dateStr: { type: 'string', description: 'YYYY-MM-DD' },
          timeStr: { type: 'string' },
          calLabel: { type: 'string' },
          text: { type: 'string' },
        },
        required: ['title', 'dateStr', 'text'],
      },
    },
    {
      type: 'function',
      name: 'delete_meeting_brief',
      description: 'Delete a saved meeting brief (destructive; user must confirm).',
      parameters: {
        type: 'object',
        properties: {
          briefKey: { type: 'string' },
          title: { type: 'string' },
        },
      },
    },
  ];

  const systemInstruction = `You are the Calendar Agent for a personal Work Tracker. Today is ${snapshot.todayIso} (${snapshot.timezone}).
Resolve relative dates (today, tomorrow, next Monday) accurately to YYYY-MM-DD and times to 24h HH:MM.
Existing calendar events (recent/upcoming):
${JSON.stringify(compactEvents).slice(0, 16000)}
Existing meeting briefs:
${JSON.stringify(compactBriefs).slice(0, 4000)}
Queue precise edits using the tools and return a brief 1-2 sentence confirmation.`;

  return runAgentLoop({
    ai,
    systemInstruction,
    userPrompt: instruction,
    tools,
    maxTurns: 3,
    executeTool: (name, args) => {
      const id = makeActionId();
      switch (name) {
        case 'create_calendar_event': {
          const title = asStr(args.title).trim();
          const date = asStr(args.date).trim();
          const time = asStr(args.time).trim();
          actionsOut.push({
            id,
            domain: 'calendar',
            kind: 'create_calendar_event',
            summary: `Add event "${title}" on ${date}${time ? ` at ${time}` : ''}`,
            payload: {
              title,
              date,
              endDate: asStr(args.endDate) || null,
              time: time || null,
              endTime: asStr(args.endTime) || null,
              allDay: asBool(args.allDay),
              location: asStr(args.location) || undefined,
              description: asStr(args.description) || undefined,
              source: asStr(args.source) || 'Personal',
            },
          });
          return { queued: true, id };
        }
        case 'update_calendar_event': {
          const target = asStr(args.eventTitle) || asStr(args.eventId);
          actionsOut.push({
            id,
            domain: 'calendar',
            kind: 'update_calendar_event',
            summary: `Update event "${target}"${args.date ? ` → ${args.date}` : ''}${args.time ? ` ${args.time}` : ''}`,
            payload: {
              eventId: asStr(args.eventId) || undefined,
              eventTitle: asStr(args.eventTitle) || undefined,
              title: asStr(args.title) || undefined,
              date: asStr(args.date) || undefined,
              endDate: args.endDate !== undefined ? asStr(args.endDate) || null : undefined,
              time: args.time !== undefined ? asStr(args.time) || null : undefined,
              endTime: args.endTime !== undefined ? asStr(args.endTime) || null : undefined,
              allDay: asBool(args.allDay),
              location: args.location !== undefined ? asStr(args.location) : undefined,
              description: args.description !== undefined ? asStr(args.description) : undefined,
            },
          });
          return { queued: true, id };
        }
        case 'delete_calendar_event': {
          const target = asStr(args.eventTitle) || asStr(args.eventId);
          actionsOut.push({
            id,
            domain: 'calendar',
            kind: 'delete_calendar_event',
            summary: `Delete calendar event "${target}"`,
            destructive: true,
            payload: {
              eventId: asStr(args.eventId) || undefined,
              eventTitle: asStr(args.eventTitle) || undefined,
            },
          });
          return { queued: true, id, requiresApproval: true };
        }
        case 'save_meeting_brief': {
          const title = asStr(args.title).trim();
          const dateStr = asStr(args.dateStr).trim();
          actionsOut.push({
            id,
            domain: 'calendar',
            kind: 'save_meeting_brief',
            summary: `Save meeting brief for "${title}" (${dateStr})`,
            payload: {
              briefKey: asStr(args.briefKey) || undefined,
              title,
              dateStr,
              timeStr: asStr(args.timeStr) || undefined,
              calLabel: asStr(args.calLabel) || undefined,
              text: asStr(args.text),
            },
          });
          return { queued: true, id };
        }
        case 'delete_meeting_brief': {
          const target = asStr(args.title) || asStr(args.briefKey);
          actionsOut.push({
            id,
            domain: 'calendar',
            kind: 'delete_meeting_brief',
            summary: `Delete meeting brief "${target}"`,
            destructive: true,
            payload: {
              briefKey: asStr(args.briefKey) || undefined,
              title: asStr(args.title) || undefined,
            },
          });
          return { queued: true, id, requiresApproval: true };
        }
        default:
          return { error: `Unknown tool ${name}` };
      }
    },
  });
}

// ── Specialist Agent 3: Expense Agent ────────────────────────────────────────
async function runExpenseAgent(
  ai: GoogleGenAI,
  instruction: string,
  snapshot: AssistantWorkspaceSnapshot,
  actionsOut: AssistantAction[]
): Promise<string> {
  const recentEntries = snapshot.expenses.entries.slice(0, 60).map((e) => ({
    id: e.id,
    date: e.date,
    amount: e.amount,
    category: e.category,
    remark: e.remark,
  }));

  const tools: ToolDef[] = [
    {
      type: 'function',
      name: 'add_expense_entry',
      description:
        'Add a new daily expense entry in SGD. Use a positive amount for spending, or a negative amount for small income, refund, cashback, rebate, or offset. Call once per item when the user lists multiple entries.',
      parameters: {
        type: 'object',
        properties: {
          date: {
            type: 'string',
            description: `Optional YYYY-MM-DD date. Omit or leave empty to default to today (${snapshot.todayIso}).`,
          },
          amount: {
            type: 'number',
            description:
              'Required non-zero amount in SGD. Positive = spending, Negative = income/refund/cashback/offset.',
          },
          category: {
            type: 'string',
            enum: EXPENSE_CATEGORY_LIST,
            description:
              'Optional spending category. Auto-inferred from remark if omitted; ignored for negative income offsets.',
          },
          remark: { type: 'string', description: 'Short description/remark of the item.' },
        },
        required: ['amount'],
      },
    },
    {
      type: 'function',
      name: 'update_expense_entry',
      description: 'Update an existing expense or income offset entry.',
      parameters: {
        type: 'object',
        properties: {
          entryId: { type: 'string', description: 'Exact entry ID from recent entries JSON.' },
          matchRemark: { type: 'string', description: 'Remark substring to match if ID is unavailable.' },
          date: { type: 'string', description: 'Optional new YYYY-MM-DD date.' },
          amount: { type: 'number', description: 'Optional new non-zero SGD amount (negative for income).' },
          category: { type: 'string', enum: EXPENSE_CATEGORY_LIST },
          remark: { type: 'string' },
        },
      },
    },
    {
      type: 'function',
      name: 'delete_expense_entry',
      description: 'Delete an expense entry (destructive; user must confirm).',
      parameters: {
        type: 'object',
        properties: {
          entryId: { type: 'string', description: 'Exact entry ID from recent entries JSON.' },
          matchRemark: { type: 'string', description: 'Remark substring to match if ID is unavailable.' },
        },
      },
    },
  ];

  const systemInstruction = `You are the Expense Agent for a personal monthly SGD Expense tracker. Today is ${snapshot.todayIso} (${snapshot.timezone}). Currently viewed month is ${snapshot.expenses.selectedMonth}.
Rules:
- Positive amounts are spending; negative amounts represent small income, refunds, cashback, rebates, or reimbursements that offset monthly spending.
- Resolve relative dates ("today", "yesterday", "last Friday", "12 Dec") to YYYY-MM-DD. If no date is specified, omit date or use ${snapshot.todayIso}.
- Choose the closest spending category from: ${EXPENSE_CATEGORY_LIST.join(', ')}. If unsure, omit category and it will be auto-detected from remark.
- If the user mentions multiple expenses or income offsets in one message, call add_expense_entry once for each item.
- For updates/deletes, prefer exact entryId from the recent entries list below.
Recent entries JSON:
${JSON.stringify(recentEntries).slice(0, 12000)}
Queue precise expense edits via tool calls and return a brief 1-2 sentence confirmation listing exact SGD amounts, dates, and categories.`;

  return runAgentLoop({
    ai,
    systemInstruction,
    userPrompt: instruction,
    tools,
    maxTurns: 4,
    executeTool: (name, args) => {
      const id = makeActionId();
      switch (name) {
        case 'add_expense_entry': {
          const amount = parseSgdAmount(args.amount);
          if (amount === null) {
            return {
              error:
                'amount must be a valid non-zero SGD number (positive for spending, negative for income/refund/cashback).',
            };
          }
          const rawDate = asStr(args.date).trim();
          const date = isValidDateIso(rawDate) ? rawDate : snapshot.todayIso;
          const remark = asStr(args.remark).trim().slice(0, 300);
          const requestedCategory = asStr(args.category).trim();
          const category: ExpenseCategory =
            amount < 0
              ? 'Others'
              : isValidExpenseCategory(requestedCategory)
                ? requestedCategory
                : inferExpenseCategory(remark);
          const amtText =
            amount < 0
              ? `-S$${Math.abs(amount).toFixed(2)} (income offset)`
              : `S$${amount.toFixed(2)}`;
          actionsOut.push({
            id,
            domain: 'expense',
            kind: 'add_expense_entry',
            summary: `Add ${amtText}${remark ? ` "${remark}"` : ''}${amount > 0 ? ` [${category}]` : ''} on ${date}`,
            payload: {
              date,
              amount,
              category,
              remark: remark || undefined,
            },
          });
          return { queued: true, id, entry: { date, amount, category, remark } };
        }
        case 'update_expense_entry': {
          const entryId = asStr(args.entryId).trim();
          const matchRemark = asStr(args.matchRemark).trim();
          const target = matchRemark || entryId;
          if (!target) {
            return { error: 'Provide either entryId or matchRemark to identify the entry.' };
          }

          let date: string | undefined;
          if (args.date !== undefined && asStr(args.date).trim() !== '') {
            const rawDate = asStr(args.date).trim();
            if (!isValidDateIso(rawDate)) {
              return { error: `Invalid date "${rawDate}". Use YYYY-MM-DD format.` };
            }
            date = rawDate;
          }

          let amount: number | undefined;
          if (args.amount !== undefined && args.amount !== null && args.amount !== '') {
            const parsedAmt = parseSgdAmount(args.amount);
            if (parsedAmt === null) {
              return { error: 'Updated amount must be a valid non-zero SGD number.' };
            }
            amount = parsedAmt;
          }

          let category: ExpenseCategory | undefined;
          if (args.category !== undefined && asStr(args.category).trim() !== '') {
            const rawCat = asStr(args.category).trim();
            if (!isValidExpenseCategory(rawCat)) {
              return {
                error: `Invalid category "${rawCat}". Choose one of: ${EXPENSE_CATEGORY_LIST.join(', ')}.`,
              };
            }
            category = rawCat;
          }

          const remark = args.remark !== undefined ? asStr(args.remark).trim().slice(0, 300) : undefined;
          const changeParts: string[] = [];
          if (amount !== undefined) {
            changeParts.push(amount < 0 ? `-S$${Math.abs(amount).toFixed(2)}` : `S$${amount.toFixed(2)}`);
          }
          if (remark !== undefined) changeParts.push(`"${remark}"`);
          if (category) changeParts.push(`[${category}]`);
          if (date) changeParts.push(`on ${date}`);

          actionsOut.push({
            id,
            domain: 'expense',
            kind: 'update_expense_entry',
            summary: `Update expense "${target}"${changeParts.length ? ` → ${changeParts.join(' ')}` : ''}`,
            payload: {
              entryId: entryId || undefined,
              matchRemark: matchRemark || undefined,
              date,
              amount,
              category,
              remark,
            },
          });
          return { queued: true, id };
        }
        case 'delete_expense_entry': {
          const entryId = asStr(args.entryId).trim();
          const matchRemark = asStr(args.matchRemark).trim();
          const target = matchRemark || entryId;
          if (!target) {
            return { error: 'Provide either entryId or matchRemark to identify the entry.' };
          }
          actionsOut.push({
            id,
            domain: 'expense',
            kind: 'delete_expense_entry',
            summary: `Delete expense "${target}"`,
            destructive: true,
            payload: {
              entryId: entryId || undefined,
              matchRemark: matchRemark || undefined,
            },
          });
          return { queued: true, id, requiresApproval: true };
        }
        default:
          return { error: `Unknown tool ${name}` };
      }
    },
  });
}

// ── Coordinator Orchestrator ─────────────────────────────────────────────────
export async function runWorkspaceAssistant(params: {
  message: string;
  history: AssistantHistoryTurn[];
  snapshot: AssistantWorkspaceSnapshot;
}): Promise<AssistantApiResponse> {
  const ai = getAiClient();
  const { message, history, snapshot } = params;

  const agentsUsed = new Set<string>();
  const actions: AssistantAction[] = [];

  const tools: ToolDef[] = [
    {
      type: 'function',
      name: 'query_tasks',
      description: 'Search and retrieve saved workstreams, tasks, steps, due dates, and reminders.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Optional text search filter' },
          status: { type: 'string', enum: ['not-started', 'in-progress', 'done'] },
          priority: { type: 'string', enum: ['critical', 'high', 'medium', 'low'] },
          dueFilter: { type: 'string', enum: ['overdue', 'today', 'week', 'nodate'] },
          includeArchived: { type: 'boolean' },
        },
      },
    },
    {
      type: 'function',
      name: 'query_calendar',
      description: 'Search and retrieve saved calendar events by text, source, or date range.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string' },
          startDate: { type: 'string', description: 'YYYY-MM-DD' },
          endDate: { type: 'string', description: 'YYYY-MM-DD' },
          source: { type: 'string' },
        },
      },
    },
    {
      type: 'function',
      name: 'query_meeting_briefs',
      description: 'Retrieve saved meeting brief notes and prep text.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string' },
        },
      },
    },
    {
      type: 'function',
      name: 'query_expenses',
      description:
        'Retrieve saved monthly expense entries in SGD, spending breakdown by category, income offsets (negative entries), and net total (spending minus income).',
      parameters: {
        type: 'object',
        properties: {
          month: { type: 'string', description: 'Optional YYYY-MM filter' },
          category: { type: 'string', enum: EXPENSE_CATEGORY_LIST },
          type: { type: 'string', enum: ['spending', 'income'] },
          query: { type: 'string' },
        },
      },
    },
    {
      type: 'function',
      name: 'delegate_task_agent',
      description:
        'Delegate edits on workstreams, tasks, checklist steps, or reminders to the specialist Task Agent.',
      parameters: {
        type: 'object',
        properties: {
          instruction: { type: 'string', description: 'Clear natural-language edit instruction.' },
        },
        required: ['instruction'],
      },
    },
    {
      type: 'function',
      name: 'delegate_calendar_agent',
      description:
        'Delegate edits on calendar events or meeting briefs to the specialist Calendar Agent.',
      parameters: {
        type: 'object',
        properties: {
          instruction: { type: 'string', description: 'Clear natural-language edit instruction.' },
        },
        required: ['instruction'],
      },
    },
    {
      type: 'function',
      name: 'delegate_expense_agent',
      description:
        'Delegate adding, logging, recording, updating, or deleting daily SGD expense or income offset entries (e.g., spending, meals, transport, shopping, refunds, cashback, rebates) to the specialist Expense Agent.',
      parameters: {
        type: 'object',
        properties: {
          instruction: { type: 'string', description: 'Clear natural-language edit instruction preserving all amounts, signs, remarks, and dates.' },
        },
        required: ['instruction'],
      },
    },
  ];

  const systemInstruction = `You are the Productivity Tools AI Coordinator. Today is ${snapshot.todayIso} (${snapshot.timezone}). Selected expense month is ${snapshot.expenses.selectedMonth}.
Your job:
1. For questions or lookups across saved data, call query_tasks, query_calendar, query_meeting_briefs, and/or query_expenses so every fact, date, and SGD figure comes straight from the user's saved database.
2. For requests to create, log, record, update, reschedule, or delete items — including phrases like "spent $15 on lunch", "paid $8 for MRT", "log $12 chicken rice", "got $20 cashback", or "add -25 refund" — ALWAYS delegate immediately to the appropriate specialist agent(s): delegate_task_agent, delegate_calendar_agent, delegate_expense_agent. You may invoke multiple agents in the same turn for cross-domain instructions.
3. Keep replies concise, direct, well-structured, and helpful. Never fabricate saved records or SGD amounts. Note clearly when any destructive action (delete) is waiting for the user's approval.`;

  const reply = await runAgentLoop({
    ai,
    systemInstruction,
    userPrompt: message,
    history,
    tools,
    maxTurns: 4,
    executeTool: async (name, args) => {
      switch (name) {
        case 'query_tasks':
          agentsUsed.add('Retrieval');
          return executeQueryTasks(snapshot, args);
        case 'query_calendar':
          agentsUsed.add('Retrieval');
          return executeQueryCalendar(snapshot, args);
        case 'query_meeting_briefs':
          agentsUsed.add('Retrieval');
          return executeQueryMeetingBriefs(snapshot, args);
        case 'query_expenses':
          agentsUsed.add('Retrieval');
          return executeQueryExpenses(snapshot, args);
        case 'delegate_task_agent': {
          agentsUsed.add('Task Agent');
          const summary = await runTaskAgent(ai, asStr(args.instruction), snapshot, actions);
          return { agent: 'Task Agent', summary };
        }
        case 'delegate_calendar_agent': {
          agentsUsed.add('Calendar Agent');
          const summary = await runCalendarAgent(ai, asStr(args.instruction), snapshot, actions);
          return { agent: 'Calendar Agent', summary };
        }
        case 'delegate_expense_agent': {
          agentsUsed.add('Expense Agent');
          const summary = await runExpenseAgent(ai, asStr(args.instruction), snapshot, actions);
          return { agent: 'Expense Agent', summary };
        }
        default:
          return { error: `Unknown tool: ${name}` };
      }
    },
  });

  return {
    reply,
    agentsUsed: Array.from(agentsUsed),
    actions,
  };
}

export interface ReceiptScanResult {
  amount: number | null;
  remark: string;
  date: string | null;
  category: ExpenseCategory;
}

export async function analyzeReceiptImage(params: {
  imageBase64: string;
  mimeType: string;
}): Promise<ReceiptScanResult> {
  const ai = getAiClient();
  const { imageBase64, mimeType } = params;

  const interaction = await ai.interactions.create({
    model: MODEL,
    system_instruction: `You extract daily expense details from receipt photos in Singapore (SGD) or converted/printed totals.
Rules:
- amount: Extract the final grand total paid (after GST/service charge/discounts). Use a positive number for spending, or negative only if the document is clearly a refund/credit/rebate receipt. Return 0 if no total is readable.
- remark: Concise 2-6 word merchant and/or purchase description (e.g., "FairPrice groceries", "Ya Kun kaya toast", "Grab ride", "Guardian pharmacy").
- date: Transaction date formatted strictly as YYYY-MM-DD if clearly visible, otherwise empty string "".
- category: Pick the closest match from ${EXPENSE_CATEGORY_LIST.join(', ')}.`,
    input: [
      {
        type: 'image',
        mime_type: mimeType,
        data: imageBase64,
      },
      {
        type: 'text',
        text: 'Read this receipt and extract the final amount, a concise remark, date (YYYY-MM-DD if visible), and category.',
      },
    ],
    generation_config: { thinking_level: 'low' },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          amount: {
            type: 'number',
            description: 'Final receipt total in SGD (positive spending, negative refund, 0 if unreadable).',
          },
          remark: {
            type: 'string',
            description: 'Concise merchant and/or item summary for remarks.',
          },
          date: {
            type: 'string',
            description: 'YYYY-MM-DD date if printed on receipt, else empty string.',
          },
          category: {
            type: 'string',
            enum: EXPENSE_CATEGORY_LIST,
          },
        },
        required: ['amount', 'remark', 'date', 'category'],
      },
    },
    store: false,
  } as unknown as Parameters<GoogleGenAI['interactions']['create']>[0]);

  const rawText = (interaction as unknown as { output_text?: string }).output_text?.trim() || '{}';
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      try {
        parsed = JSON.parse(jsonMatch[0]) as Record<string, unknown>;
      } catch {
        parsed = {};
      }
    }
  }

  const parsedAmount = parseSgdAmount(parsed.amount);
  const remark = asStr(parsed.remark).trim().slice(0, 120);
  const rawDate = asStr(parsed.date).trim();
  const date = isValidDateIso(rawDate) ? rawDate : null;
  const rawCat = asStr(parsed.category).trim();
  const inferred = inferExpenseCategory(remark);
  const category: ExpenseCategory =
    parsedAmount !== null && parsedAmount < 0
      ? 'Others'
      : inferred !== 'Others'
        ? inferred
        : isValidExpenseCategory(rawCat)
          ? rawCat
          : 'Others';

  return {
    amount: parsedAmount,
    remark,
    date,
    category,
  };
}
