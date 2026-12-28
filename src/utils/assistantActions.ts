import type {
  AssistantAction,
  AssistantWorkspaceSnapshot,
} from '../types/assistant';
import type { ExpenseCategory, ExpenseData, ExpenseEntry } from '../types/expense';
import type {
  IcsEvent,
  MeetingBrief,
  PriorityLevel,
  Step,
  StepColor,
  Task,
  TaskStatus,
  TrackerData,
  Workstream,
} from '../types/tracker';
import {
  currentDateIso,
  inferExpenseCategory,
  isValidDateIso,
  isValidExpenseCategory,
  makeExpenseId,
  round2,
} from './expense';

const VALID_PRIORITIES = new Set<PriorityLevel>(['critical', 'high', 'medium', 'low']);
const VALID_STATUSES = new Set<TaskStatus>(['not-started', 'in-progress', 'done']);
const VALID_COLORS = new Set<string>([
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

function uid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function norm(str: string | undefined | null): string {
  return String(str ?? '').trim().toLowerCase();
}

export function buildWorkspaceSnapshot(
  tracker: TrackerData,
  expenses: ExpenseData
): AssistantWorkspaceSnapshot {
  const now = new Date();
  const tz =
    typeof Intl !== 'undefined'
      ? Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
      : 'UTC';
  const pad = (n: number) => String(n).padStart(2, '0');
  const todayIso = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

  // Include all active/archived workstreams with compact notes (bounded for fast prompting)
  const workstreams = tracker.workstreams.map((ws) => ({
    id: ws.id,
    name: ws.name,
    deadline: ws.deadline || '',
    priority: ws.priority,
    archived: Boolean(ws.archived),
    remarks: (ws.remarks || '').slice(0, 600),
    tasks: ws.tasks.map((t) => ({
      id: t.id,
      title: t.title,
      due: t.due || '',
      status: t.status,
      notes: (t.notes || '').slice(0, 600),
      steps: t.steps.map((s) => ({
        id: s.id,
        title: s.title,
        notes: (s.notes || '').slice(0, 400),
        done: Boolean(s.done),
        current: Boolean(s.current),
        reminder: Boolean(s.reminder),
        reminderDate: s.reminderDate || null,
      })),
    })),
  }));

  // Keep calendar events bounded to recent/upcoming ~350 events so payloads stay snappy
  const calendarEvents = [...tracker.icsEvents]
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
    .slice(0, 350)
    .map((ev) => ({
      id: ev.id,
      title: ev.title,
      date: ev.date || '',
      endDate: ev.endDate || null,
      time: ev.time || null,
      endTime: ev.endTime || null,
      allDay: Boolean(ev.allDay),
      location: (ev.location || '').slice(0, 200),
      description: (ev.description || '').slice(0, 400),
      source: ev.source || 'AI Assistant',
    }));

  const meetingBriefs = Object.entries(tracker.meetingBriefs || {})
    .slice(0, 120)
    .map(([key, b]) => ({
      key,
      title: b.title || '',
      dateStr: b.dateStr || '',
      timeStr: b.timeStr || '',
      calLabel: b.calLabel || '',
      text: (b.text || '').slice(0, 1200),
      updatedAt: b.updatedAt || 0,
    }));

  const recentExpenses = [...expenses.entries]
    .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || 0) - (a.createdAt || 0))
    .slice(0, 500)
    .map((e) => ({
      id: e.id,
      date: e.date,
      amount: e.amount,
      category: e.category,
      remark: (e.remark || '').slice(0, 200),
      createdAt: e.createdAt || 0,
    }));

  return {
    todayIso,
    timezone: tz,
    workstreams,
    calendarEvents,
    meetingBriefs,
    expenses: {
      selectedMonth: expenses.selectedMonth,
      entries: recentExpenses,
    },
  };
}

function findWorkstreamIndex(
  workstreams: Workstream[],
  id?: string,
  name?: string
): number {
  if (id) {
    const byId = workstreams.findIndex((w) => w.id === id);
    if (byId >= 0) return byId;
  }
  const n = norm(name);
  if (n) {
    const exact = workstreams.findIndex((w) => norm(w.name) === n);
    if (exact >= 0) return exact;
    const partial = workstreams.findIndex((w) => norm(w.name).includes(n));
    if (partial >= 0) return partial;
  }
  return -1;
}

function findTaskLocation(
  workstreams: Workstream[],
  wsId?: string,
  wsName?: string,
  taskId?: string,
  taskTitle?: string
): { wi: number; ti: number } | null {
  const tryWs = (wi: number) => {
    const tasks = workstreams[wi].tasks;
    if (taskId) {
      const idx = tasks.findIndex((t) => t.id === taskId);
      if (idx >= 0) return { wi, ti: idx };
    }
    const n = norm(taskTitle);
    if (n) {
      const exact = tasks.findIndex((t) => norm(t.title) === n);
      if (exact >= 0) return { wi, ti: exact };
      const partial = tasks.findIndex((t) => norm(t.title).includes(n));
      if (partial >= 0) return { wi, ti: partial };
    }
    return null;
  };

  const preferredWi = findWorkstreamIndex(workstreams, wsId, wsName);
  if (preferredWi >= 0) {
    const hit = tryWs(preferredWi);
    if (hit) return hit;
  }
  for (let wi = 0; wi < workstreams.length; wi++) {
    const hit = tryWs(wi);
    if (hit) return hit;
  }
  return null;
}

function findStepIndex(steps: Step[], stepId?: string, stepTitle?: string): number {
  if (stepId) {
    const byId = steps.findIndex((s) => s.id === stepId);
    if (byId >= 0) return byId;
  }
  const n = norm(stepTitle);
  if (n) {
    const exact = steps.findIndex((s) => norm(s.title) === n);
    if (exact >= 0) return exact;
    const partial = steps.findIndex((s) => norm(s.title).includes(n));
    if (partial >= 0) return partial;
  }
  return -1;
}

function findExpenseIndex(
  entries: ExpenseEntry[],
  entryId?: string,
  matchRemark?: string
): number {
  if (entryId) {
    const byId = entries.findIndex((e) => e.id === entryId);
    if (byId >= 0) return byId;
  }
  const n = norm(matchRemark);
  if (n) {
    const exact = entries.findIndex((e) => norm(e.remark) === n);
    if (exact >= 0) return exact;
    const partial = entries.findIndex((e) => norm(e.remark).includes(n));
    if (partial >= 0) return partial;
  }
  return -1;
}

function cloneTrackerForMutation(t: TrackerData): TrackerData {
  return {
    ...t,
    workstreams: t.workstreams.map((w) => ({
      ...w,
      tasks: w.tasks.map((task) => ({
        ...task,
        steps: task.steps.map((s) => ({ ...s })),
      })),
    })),
    icsEvents: t.icsEvents.map((e) => ({ ...e, exdates: [...(e.exdates || [])] })),
    calMeta: { ...t.calMeta },
    meetingBriefs: { ...t.meetingBriefs },
  };
}

function cloneExpensesForMutation(e: ExpenseData): ExpenseData {
  return {
    selectedMonth: e.selectedMonth,
    entries: e.entries.map((item) => ({ ...item })),
  };
}

export interface AppliedActionsOutcome {
  nextTracker: TrackerData;
  nextExpenses: ExpenseData;
  trackerChanged: boolean;
  expensesChanged: boolean;
  results: Record<string, { status: 'applied' | 'failed'; error?: string }>;
}

export function applyAssistantActions(
  actions: AssistantAction[],
  currentTracker: TrackerData,
  currentExpenses: ExpenseData
): AppliedActionsOutcome {
  const nextTracker = cloneTrackerForMutation(currentTracker);
  const nextExpenses = cloneExpensesForMutation(currentExpenses);
  let trackerChanged = false;
  let expensesChanged = false;
  const results: Record<string, { status: 'applied' | 'failed'; error?: string }> = {};
  const nowTs = Date.now();
  const todayIso = currentDateIso();

  let expenseSeq = 0;
  for (const action of actions) {
    try {
      switch (action.kind) {
        // ── TASK AGENT ──────────────────────────────────────────────────────
        case 'create_workstream': {
          const p = action.payload;
          const name = p.name.trim();
          if (!name) throw new Error('Workstream name is required.');
          const ws: Workstream = {
            id: uid('ws'),
            name,
            deadline: p.deadline || '',
            priority: p.priority && VALID_PRIORITIES.has(p.priority) ? p.priority : 'medium',
            progOverride: null,
            remarks: p.remarks || '',
            tasks: [],
            archived: false,
            createdAt: nowTs,
            updatedAt: nowTs,
          };
          nextTracker.workstreams.push(ws);
          nextTracker.wsIdx = nextTracker.workstreams.length - 1;
          nextTracker.taskIdx = 0;
          trackerChanged = true;
          results[action.id] = { status: 'applied' };
          break;
        }
        case 'update_workstream': {
          const p = action.payload;
          const wi = findWorkstreamIndex(nextTracker.workstreams, p.workstreamId, p.workstreamName);
          if (wi < 0) throw new Error(`Workstream "${p.workstreamName || p.workstreamId}" not found.`);
          const ws = nextTracker.workstreams[wi];
          if (p.name !== undefined && p.name.trim()) ws.name = p.name.trim();
          if (p.deadline !== undefined) ws.deadline = p.deadline;
          if (p.priority && VALID_PRIORITIES.has(p.priority)) ws.priority = p.priority;
          if (p.remarks !== undefined) ws.remarks = p.remarks;
          if (p.archived !== undefined) ws.archived = Boolean(p.archived);
          ws.updatedAt = nowTs;
          trackerChanged = true;
          results[action.id] = { status: 'applied' };
          break;
        }
        case 'delete_workstream': {
          const p = action.payload;
          const wi = findWorkstreamIndex(nextTracker.workstreams, p.workstreamId, p.workstreamName);
          if (wi < 0) throw new Error(`Workstream "${p.workstreamName || p.workstreamId}" not found.`);
          nextTracker.workstreams.splice(wi, 1);
          nextTracker.wsIdx = Math.max(0, Math.min(nextTracker.wsIdx, nextTracker.workstreams.length - 1));
          nextTracker.taskIdx = 0;
          trackerChanged = true;
          results[action.id] = { status: 'applied' };
          break;
        }
        case 'create_task': {
          const p = action.payload;
          const title = p.title.trim();
          if (!title) throw new Error('Task title is required.');
          let wi = findWorkstreamIndex(nextTracker.workstreams, p.workstreamId, p.workstreamName);
          if (wi < 0 && p.workstreamName) {
            const newWs: Workstream = {
              id: uid('ws'),
              name: p.workstreamName.trim(),
              deadline: '',
              priority: 'medium',
              progOverride: null,
              remarks: '',
              tasks: [],
              archived: false,
              createdAt: nowTs,
              updatedAt: nowTs,
            };
            nextTracker.workstreams.push(newWs);
            wi = nextTracker.workstreams.length - 1;
          }
          if (wi < 0) {
            wi = nextTracker.workstreams.findIndex((w) => !w.archived);
          }
          if (wi < 0) throw new Error('No workstream exists yet. Create a workstream first.');
          const task: Task = {
            id: uid('t'),
            title,
            due: p.due || '',
            status: p.status && VALID_STATUSES.has(p.status) ? p.status : 'not-started',
            notes: p.notes || '',
            steps: [],
            completedOpen: false,
            createdAt: nowTs,
            updatedAt: nowTs,
          };
          nextTracker.workstreams[wi].tasks.push(task);
          nextTracker.workstreams[wi].updatedAt = nowTs;
          nextTracker.wsIdx = wi;
          nextTracker.taskIdx = nextTracker.workstreams[wi].tasks.length - 1;
          trackerChanged = true;
          results[action.id] = { status: 'applied' };
          break;
        }
        case 'update_task': {
          const p = action.payload;
          const loc = findTaskLocation(
            nextTracker.workstreams,
            p.workstreamId,
            p.workstreamName,
            p.taskId,
            p.taskTitle
          );
          if (!loc) throw new Error(`Task "${p.taskTitle || p.taskId}" not found.`);
          const task = nextTracker.workstreams[loc.wi].tasks[loc.ti];
          if (p.title !== undefined && p.title.trim()) task.title = p.title.trim();
          if (p.due !== undefined) task.due = p.due;
          if (p.status && VALID_STATUSES.has(p.status)) task.status = p.status;
          if (p.notes !== undefined) task.notes = p.notes;
          task.updatedAt = nowTs;
          nextTracker.workstreams[loc.wi].updatedAt = nowTs;
          trackerChanged = true;
          results[action.id] = { status: 'applied' };
          break;
        }
        case 'delete_task': {
          const p = action.payload;
          const loc = findTaskLocation(
            nextTracker.workstreams,
            p.workstreamId,
            p.workstreamName,
            p.taskId,
            p.taskTitle
          );
          if (!loc) throw new Error(`Task "${p.taskTitle || p.taskId}" not found.`);
          nextTracker.workstreams[loc.wi].tasks.splice(loc.ti, 1);
          nextTracker.workstreams[loc.wi].updatedAt = nowTs;
          nextTracker.taskIdx = Math.max(
            0,
            Math.min(nextTracker.taskIdx, nextTracker.workstreams[loc.wi].tasks.length - 1)
          );
          trackerChanged = true;
          results[action.id] = { status: 'applied' };
          break;
        }
        case 'create_step': {
          const p = action.payload;
          const title = p.title.trim();
          if (!title) throw new Error('Step title is required.');
          const loc = findTaskLocation(
            nextTracker.workstreams,
            p.workstreamId,
            p.workstreamName,
            p.taskId,
            p.taskTitle
          );
          if (!loc) throw new Error(`Task "${p.taskTitle || p.taskId}" not found.`);
          const step: Step = {
            id: uid('s'),
            title,
            notes: p.notes || '',
            color: p.color && VALID_COLORS.has(p.color) ? (p.color as StepColor) : null,
            done: false,
            current: Boolean(p.current),
            reminder: Boolean(p.reminder || p.reminderDate),
            reminderDate: p.reminderDate || null,
            createdAt: nowTs,
            updatedAt: nowTs,
          };
          nextTracker.workstreams[loc.wi].tasks[loc.ti].steps.push(step);
          nextTracker.workstreams[loc.wi].tasks[loc.ti].updatedAt = nowTs;
          nextTracker.workstreams[loc.wi].updatedAt = nowTs;
          trackerChanged = true;
          results[action.id] = { status: 'applied' };
          break;
        }
        case 'update_step': {
          const p = action.payload;
          const loc = findTaskLocation(
            nextTracker.workstreams,
            p.workstreamId,
            p.workstreamName,
            p.taskId,
            p.taskTitle
          );
          if (!loc) throw new Error(`Task "${p.taskTitle || p.taskId}" not found.`);
          const task = nextTracker.workstreams[loc.wi].tasks[loc.ti];
          const si = findStepIndex(task.steps, p.stepId, p.stepTitle);
          if (si < 0) throw new Error(`Step "${p.stepTitle || p.stepId}" not found.`);
          const step = task.steps[si];
          if (p.title !== undefined && p.title.trim()) step.title = p.title.trim();
          if (p.notes !== undefined) step.notes = p.notes;
          if (p.done !== undefined) step.done = Boolean(p.done);
          if (p.current !== undefined) step.current = Boolean(p.current);
          if (p.reminder !== undefined) step.reminder = Boolean(p.reminder);
          if (p.reminderDate !== undefined) {
            step.reminderDate = p.reminderDate;
            if (p.reminderDate) step.reminder = true;
          }
          if (p.color !== undefined) {
            step.color = p.color && VALID_COLORS.has(p.color) ? (p.color as StepColor) : null;
          }
          step.updatedAt = nowTs;
          task.updatedAt = nowTs;
          nextTracker.workstreams[loc.wi].updatedAt = nowTs;
          trackerChanged = true;
          results[action.id] = { status: 'applied' };
          break;
        }
        case 'delete_step': {
          const p = action.payload;
          const loc = findTaskLocation(
            nextTracker.workstreams,
            p.workstreamId,
            p.workstreamName,
            p.taskId,
            p.taskTitle
          );
          if (!loc) throw new Error(`Task "${p.taskTitle || p.taskId}" not found.`);
          const task = nextTracker.workstreams[loc.wi].tasks[loc.ti];
          const si = findStepIndex(task.steps, p.stepId, p.stepTitle);
          if (si < 0) throw new Error(`Step "${p.stepTitle || p.stepId}" not found.`);
          task.steps.splice(si, 1);
          task.updatedAt = nowTs;
          nextTracker.workstreams[loc.wi].updatedAt = nowTs;
          trackerChanged = true;
          results[action.id] = { status: 'applied' };
          break;
        }

        // ── CALENDAR AGENT ──────────────────────────────────────────────────
        case 'create_calendar_event': {
          const p = action.payload;
          if (!p.title.trim() || !p.date) {
            throw new Error('Calendar event title and date are required.');
          }
          const src = (p.source || 'Personal').trim() || 'Personal';
          const ev: IcsEvent = {
            id: uid('ev'),
            uid: uid('uid'),
            title: p.title.trim(),
            date: p.date,
            endDate: p.endDate || null,
            time: p.allDay ? null : p.time || null,
            endTime: p.allDay ? null : p.endTime || null,
            allDay: Boolean(p.allDay || (!p.time && !p.endTime)),
            location: p.location || '',
            description: p.description || '',
            source: src,
            rrule: null,
            exdates: [],
          };
          nextTracker.icsEvents.push(ev);
          if (!nextTracker.calMeta[src]) {
            nextTracker.calMeta[src] = { colorKey: 'indigo', enabled: true };
          }
          trackerChanged = true;
          results[action.id] = { status: 'applied' };
          break;
        }
        case 'update_calendar_event': {
          const p = action.payload;
          let idx = -1;
          if (p.eventId) {
            idx = nextTracker.icsEvents.findIndex((e) => e.id === p.eventId);
          }
          if (idx < 0 && p.eventTitle) {
            const n = norm(p.eventTitle);
            idx = nextTracker.icsEvents.findIndex((e) => norm(e.title) === n);
            if (idx < 0) idx = nextTracker.icsEvents.findIndex((e) => norm(e.title).includes(n));
          }
          if (idx < 0) throw new Error(`Calendar event "${p.eventTitle || p.eventId}" not found.`);
          const ev = nextTracker.icsEvents[idx];
          if (p.title !== undefined && p.title.trim()) ev.title = p.title.trim();
          if (p.date !== undefined) ev.date = p.date;
          if (p.endDate !== undefined) ev.endDate = p.endDate;
          if (p.allDay !== undefined) ev.allDay = Boolean(p.allDay);
          if (p.time !== undefined) {
            ev.time = p.time;
            if (p.time) ev.allDay = false;
          }
          if (p.endTime !== undefined) ev.endTime = p.endTime;
          if (p.location !== undefined) ev.location = p.location;
          if (p.description !== undefined) ev.description = p.description;
          trackerChanged = true;
          results[action.id] = { status: 'applied' };
          break;
        }
        case 'delete_calendar_event': {
          const p = action.payload;
          let idx = -1;
          if (p.eventId) {
            idx = nextTracker.icsEvents.findIndex((e) => e.id === p.eventId);
          }
          if (idx < 0 && p.eventTitle) {
            const n = norm(p.eventTitle);
            idx = nextTracker.icsEvents.findIndex((e) => norm(e.title) === n);
            if (idx < 0) idx = nextTracker.icsEvents.findIndex((e) => norm(e.title).includes(n));
          }
          if (idx < 0) throw new Error(`Calendar event "${p.eventTitle || p.eventId}" not found.`);
          nextTracker.icsEvents.splice(idx, 1);
          trackerChanged = true;
          results[action.id] = { status: 'applied' };
          break;
        }
        case 'save_meeting_brief': {
          const p = action.payload;
          const key = p.briefKey?.trim() || `ai_${p.dateStr}_${norm(p.title).replace(/[^a-z0-9]+/g, '_').slice(0, 32)}`;
          const brief: MeetingBrief = {
            title: p.title.trim(),
            dateStr: p.dateStr,
            timeStr: p.timeStr || '',
            calLabel: p.calLabel || 'Meeting',
            text: p.text,
            updatedAt: nowTs,
          };
          nextTracker.meetingBriefs[key] = brief;
          trackerChanged = true;
          results[action.id] = { status: 'applied' };
          break;
        }
        case 'delete_meeting_brief': {
          const p = action.payload;
          let targetKey = p.briefKey && nextTracker.meetingBriefs[p.briefKey] ? p.briefKey : '';
          if (!targetKey && p.title) {
            const n = norm(p.title);
            const hit = Object.entries(nextTracker.meetingBriefs).find(([, b]) =>
              norm(b.title).includes(n)
            );
            if (hit) targetKey = hit[0];
          }
          if (!targetKey) throw new Error(`Meeting brief "${p.title || p.briefKey}" not found.`);
          delete nextTracker.meetingBriefs[targetKey];
          trackerChanged = true;
          results[action.id] = { status: 'applied' };
          break;
        }

        // ── EXPENSE AGENT ───────────────────────────────────────────────────
        case 'add_expense_entry': {
          const p = action.payload;
          const amount = round2(Number(p.amount));
          if (!Number.isFinite(amount) || amount === 0) {
            throw new Error('Expense amount must be a non-zero SGD number.');
          }
          const date = isValidDateIso(p.date) ? p.date : todayIso;
          const remark = (p.remark || '').trim().slice(0, 300);
          const category: ExpenseCategory =
            amount < 0
              ? 'Others'
              : isValidExpenseCategory(p.category)
                ? p.category
                : inferExpenseCategory(remark);
          const entryTs = nowTs + expenseSeq++;
          const entry: ExpenseEntry = {
            id: makeExpenseId(),
            date,
            amount,
            category,
            remark,
            createdAt: entryTs,
            updatedAt: entryTs,
          };
          nextExpenses.entries.unshift(entry);
          nextExpenses.selectedMonth = date.slice(0, 7);
          expensesChanged = true;
          results[action.id] = { status: 'applied' };
          break;
        }
        case 'update_expense_entry': {
          const p = action.payload;
          const idx = findExpenseIndex(nextExpenses.entries, p.entryId, p.matchRemark);
          if (idx < 0) {
            throw new Error(`Expense entry "${p.matchRemark || p.entryId}" not found.`);
          }
          const entry = nextExpenses.entries[idx];
          if (p.date && isValidDateIso(p.date)) {
            entry.date = p.date;
            nextExpenses.selectedMonth = p.date.slice(0, 7);
          }
          if (p.amount !== undefined) {
            const nextAmt = round2(Number(p.amount));
            if (!Number.isFinite(nextAmt) || nextAmt === 0) {
              throw new Error('Updated amount must be a non-zero SGD number.');
            }
            entry.amount = nextAmt;
          }
          if (p.remark !== undefined) entry.remark = p.remark.trim().slice(0, 300);
          if (entry.amount < 0) {
            entry.category = 'Others';
          } else if (p.category && isValidExpenseCategory(p.category)) {
            entry.category = p.category;
          } else if (p.remark !== undefined) {
            entry.category = inferExpenseCategory(entry.remark);
          }
          entry.updatedAt = nowTs + expenseSeq++;
          expensesChanged = true;
          results[action.id] = { status: 'applied' };
          break;
        }
        case 'delete_expense_entry': {
          const p = action.payload;
          const idx = findExpenseIndex(nextExpenses.entries, p.entryId, p.matchRemark);
          if (idx < 0) {
            throw new Error(`Expense entry "${p.matchRemark || p.entryId}" not found.`);
          }
          nextExpenses.entries.splice(idx, 1);
          expensesChanged = true;
          results[action.id] = { status: 'applied' };
          break;
        }
        default: {
          const unknown = action as { id: string; kind: string };
          results[unknown.id] = {
            status: 'failed',
            error: `Unsupported action kind: ${unknown.kind}`,
          };
        }
      }
    } catch (err) {
      results[action.id] = {
        status: 'failed',
        error: err instanceof Error ? err.message : 'Unable to apply action.',
      };
    }
  }

  return {
    nextTracker,
    nextExpenses,
    trackerChanged,
    expensesChanged,
    results,
  };
}
