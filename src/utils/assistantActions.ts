import type { AppliedActionSummary, AssistantAction } from '../types/assistant';
import type { ExpenseCategory, ExpenseData, ExpenseEntry } from '../types/expense';
import type {
  IcsEvent,
  PriorityLevel,
  Step,
  StepColor,
  Task,
  TaskStatus,
  TrackerData,
  Workstream,
} from '../types/tracker';
import { uid } from './dates';
import {
  computeMonthSummary,
  currentDateIso,
  inferExpenseCategory,
  isValidDateIso,
  isValidExpenseCategory,
  isValidMonthKey,
  makeExpenseId,
  round2,
} from './expense';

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

function isTimeHHMM(val: unknown): val is string {
  return typeof val === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(val.trim());
}

function clampStr(val: unknown, max: number): string {
  return typeof val === 'string' ? val.trim().slice(0, max) : '';
}

function findWorkstreamIndex(
  workstreams: Workstream[],
  wsId?: string,
  wsName?: string
): number {
  if (wsId) {
    const byId = workstreams.findIndex((w) => w.id === wsId);
    if (byId >= 0) return byId;
  }
  if (wsName) {
    const needle = wsName.trim().toLowerCase();
    const exact = workstreams.findIndex((w) => w.name.trim().toLowerCase() === needle);
    if (exact >= 0) return exact;
    const partial = workstreams.findIndex((w) => w.name.trim().toLowerCase().includes(needle));
    if (partial >= 0) return partial;
  }
  return -1;
}

function findTaskLocation(
  workstreams: Workstream[],
  taskId?: string,
  wsId?: string,
  wsName?: string,
  taskTitle?: string
): { wsIdx: number; taskIdx: number } | null {
  if (taskId) {
    for (let wi = 0; wi < workstreams.length; wi++) {
      const ti = workstreams[wi].tasks.findIndex((t) => t.id === taskId);
      if (ti >= 0) return { wsIdx: wi, taskIdx: ti };
    }
  }
  const preferredWsIdx = findWorkstreamIndex(workstreams, wsId, wsName);
  const searchWsIndices =
    preferredWsIdx >= 0
      ? [preferredWsIdx, ...workstreams.map((_, i) => i).filter((i) => i !== preferredWsIdx)]
      : workstreams.map((_, i) => i);

  if (taskTitle) {
    const needle = taskTitle.trim().toLowerCase();
    for (const wi of searchWsIndices) {
      const ti = workstreams[wi].tasks.findIndex(
        (t) => t.title.trim().toLowerCase() === needle
      );
      if (ti >= 0) return { wsIdx: wi, taskIdx: ti };
    }
    for (const wi of searchWsIndices) {
      const ti = workstreams[wi].tasks.findIndex((t) =>
        t.title.trim().toLowerCase().includes(needle)
      );
      if (ti >= 0) return { wsIdx: wi, taskIdx: ti };
    }
  }
  return null;
}

export function buildAssistantSnapshot(
  trackerData: TrackerData,
  expenseData: ExpenseData
): Record<string, unknown> {
  const today = currentDateIso();
  const monthsSet = new Set<string>([expenseData.selectedMonth, today.slice(0, 7)]);
  for (const e of expenseData.entries) {
    if (isValidDateIso(e.date)) monthsSet.add(e.date.slice(0, 7));
  }
  const monthlySummaries = Array.from(monthsSet)
    .sort((a, b) => b.localeCompare(a))
    .slice(0, 6)
    .map((m) => {
      const s = computeMonthSummary(expenseData.entries, m);
      return {
        month: m,
        spending: s.spending,
        income: s.income,
        net: s.net,
        entryCount: s.sortedEntries.length,
        byCategory: s.categorySlices.map((sl) => ({
          category: sl.category,
          amount: sl.amount,
          count: sl.count,
        })),
      };
    });

  const sortedExpenses = [...expenseData.entries]
    .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || 0) - (a.createdAt || 0))
    .slice(0, 250)
    .map((e) => ({
      id: e.id,
      date: e.date,
      amount: e.amount,
      category: e.category,
      remark: e.remark,
    }));

  const workstreams = trackerData.workstreams.map((w, idx) => ({
    id: w.id,
    name: w.name,
    isActiveSelected: idx === trackerData.wsIdx,
    deadline: w.deadline || null,
    priority: w.priority,
    progOverride: w.progOverride,
    remarks: w.remarks ? w.remarks.slice(0, 240) : '',
    archived: !!w.archived,
    tasks: (w.tasks || []).map((t) => ({
      id: t.id,
      title: t.title,
      due: t.due || null,
      status: t.status,
      notes: t.notes ? t.notes.slice(0, 240) : '',
      steps: (t.steps || []).map((s) => ({
        id: s.id,
        title: s.title,
        done: !!s.done,
        current: !!s.current,
        color: s.color,
        reminder: !!s.reminder,
        reminderDate: s.reminderDate || null,
        notes: s.notes ? s.notes.slice(0, 160) : '',
      })),
    })),
  }));

  const calendarEvents = [...trackerData.icsEvents]
    .sort((a, b) => (a.date || '').localeCompare(b.date || ''))
    .slice(0, 220)
    .map((ev) => ({
      id: ev.id,
      title: ev.title,
      date: ev.date,
      endDate: ev.endDate || null,
      time: ev.time || null,
      endTime: ev.endTime || null,
      allDay: !!ev.allDay,
      location: ev.location || '',
      description: ev.description ? ev.description.slice(0, 180) : '',
      source: ev.source || 'Imported Calendar',
      recurring: !!ev.rrule,
    }));

  const meetingBriefs = Object.entries(trackerData.meetingBriefs || {})
    .slice(0, 60)
    .map(([prepKey, b]) => ({
      prepKey,
      title: b.title,
      dateStr: b.dateStr,
      timeStr: b.timeStr,
      calLabel: b.calLabel,
      text: (b.text || '').slice(0, 300),
    }));

  const calendars = Object.entries(trackerData.calMeta || {}).map(([calKey, meta]) => ({
    calKey,
    enabled: meta.enabled !== false,
    colorKey: meta.colorKey,
  }));

  return {
    today,
    expense: {
      currency: 'SGD',
      selectedMonth: expenseData.selectedMonth,
      totalEntriesSaved: expenseData.entries.length,
      monthlySummaries,
      entries: sortedExpenses,
    },
    workstreams,
    calendar: {
      totalEventsSaved: trackerData.icsEvents.length,
      calendars,
      events: calendarEvents,
      meetingBriefs,
    },
  };
}

export interface ApplyActionsResult {
  nextTrackerData: TrackerData;
  nextExpenseData: ExpenseData;
  touchedTracker: boolean;
  touchedExpense: boolean;
  applied: AppliedActionSummary[];
  skipped: string[];
}

export function applyAssistantActions(
  rawActions: AssistantAction[],
  trackerData: TrackerData,
  expenseData: ExpenseData
): ApplyActionsResult {
  let nextWs = trackerData.workstreams.map((w) => ({
    ...w,
    tasks: (w.tasks || []).map((t) => ({
      ...t,
      steps: (t.steps || []).map((s) => ({ ...s })),
    })),
  }));
  let nextWsIdx = trackerData.wsIdx;
  let nextTaskIdx = trackerData.taskIdx;
  let nextIcsEvents = [...trackerData.icsEvents];
  const nextCalMeta = { ...trackerData.calMeta };
  const nextBriefs = { ...trackerData.meetingBriefs };

  let nextExpenses = [...expenseData.entries];
  let nextSelectedMonth = expenseData.selectedMonth;

  let touchedTracker = false;
  let touchedExpense = false;
  const applied: AppliedActionSummary[] = [];
  const skipped: string[] = [];

  const pushApplied = (
    tab: 'expense' | 'tasks' | 'calendar',
    label: string
  ) => {
    applied.push({
      id: uid(),
      tab,
      label,
      targetAppTab:
        tab === 'expense' ? 'expense' : tab === 'calendar' ? 'calendar' : 'tracker',
      targetMobileTab:
        tab === 'expense' ? 'expense' : tab === 'calendar' ? 'calendar' : 'tasks',
    });
  };

  for (const act of rawActions.slice(0, 25)) {
    const now = Date.now();
    switch (act.type) {
      // ── EXPENSE ──────────────────────────────────────────────────────────────
      case 'add_expense': {
        const amt = typeof act.amount === 'number' ? round2(act.amount) : NaN;
        if (!Number.isFinite(amt) || amt === 0) {
          skipped.push('Skipped expense without a valid non-zero amount.');
          break;
        }
        const date = isValidDateIso(act.date) ? act.date : currentDateIso();
        const remark = clampStr(act.remark || act.title || act.name, 300);
        const category: ExpenseCategory = isValidExpenseCategory(act.category)
          ? act.category
          : amt > 0
            ? inferExpenseCategory(remark)
            : 'Others';
        const entry: ExpenseEntry = {
          id: makeExpenseId(),
          date,
          amount: amt,
          category,
          remark,
          createdAt: now,
          updatedAt: now,
        };
        nextExpenses.push(entry);
        nextSelectedMonth = date.slice(0, 7);
        touchedExpense = true;
        pushApplied(
          'expense',
          `${amt < 0 ? 'Added income' : 'Added expense'}: ${amt < 0 ? '-' : ''}S$${Math.abs(amt).toFixed(2)}${remark ? ` (${remark})` : ''}`
        );
        break;
      }

      case 'update_expense': {
        const idx = nextExpenses.findIndex((e) => e.id === act.id);
        if (idx < 0) {
          skipped.push('Could not find the expense entry to update.');
          break;
        }
        const cur = nextExpenses[idx];
        const nextAmt =
          typeof act.amount === 'number' && Number.isFinite(act.amount) && act.amount !== 0
            ? round2(act.amount)
            : cur.amount;
        const nextDate = isValidDateIso(act.date) ? act.date : cur.date;
        const nextRemark =
          act.remark !== undefined ? clampStr(act.remark, 300) : cur.remark;
        const nextCat: ExpenseCategory = isValidExpenseCategory(act.category)
          ? act.category
          : cur.category;
        nextExpenses[idx] = {
          ...cur,
          amount: nextAmt,
          date: nextDate,
          remark: nextRemark,
          category: nextCat,
          updatedAt: now,
        };
        touchedExpense = true;
        pushApplied(
          'expense',
          `Updated expense: ${nextRemark || nextCat} (${nextAmt < 0 ? '-' : ''}S$${Math.abs(nextAmt).toFixed(2)})`
        );
        break;
      }

      case 'delete_expense': {
        const idx = nextExpenses.findIndex((e) => e.id === act.id);
        if (idx < 0) {
          skipped.push('Could not find the expense entry to delete.');
          break;
        }
        const [removed] = nextExpenses.splice(idx, 1);
        touchedExpense = true;
        pushApplied(
          'expense',
          `Deleted expense: ${removed.remark || removed.category} (S$${Math.abs(removed.amount).toFixed(2)})`
        );
        break;
      }

      case 'set_expense_month': {
        if (!isValidMonthKey(act.month)) {
          skipped.push('Invalid month for expense view.');
          break;
        }
        nextSelectedMonth = act.month;
        touchedExpense = true;
        pushApplied('expense', `Switched Expense view to ${act.month}`);
        break;
      }

      // ── WORKSTREAMS ──────────────────────────────────────────────────────────
      case 'add_workstream': {
        const name = clampStr(act.name || act.title, 120);
        if (!name) {
          skipped.push('Skipped workstream with no name.');
          break;
        }
        const newWs: Workstream = {
          id: uid(),
          name,
          deadline: isValidDateIso(act.deadline) ? act.deadline : '',
          priority: act.priority && VALID_PRIORITIES.has(act.priority) ? act.priority : 'medium',
          progOverride:
            typeof act.progOverride === 'number' && Number.isFinite(act.progOverride)
              ? Math.max(0, Math.min(100, Math.round(act.progOverride)))
              : null,
          remarks: clampStr(act.remarks || act.notes, 1000),
          tasks: [],
          archived: false,
          createdAt: now,
          updatedAt: now,
        };
        nextWs = [...nextWs, newWs];
        nextWsIdx = nextWs.length - 1;
        nextTaskIdx = 0;
        touchedTracker = true;
        pushApplied('tasks', `Created workstream: ${name}`);
        break;
      }

      case 'update_workstream': {
        const wi = findWorkstreamIndex(nextWs, act.wsId || act.id, act.wsName);
        if (wi < 0) {
          skipped.push('Could not find the workstream to update.');
          break;
        }
        const cur = nextWs[wi];
        nextWs[wi] = {
          ...cur,
          name: act.name || act.title ? clampStr(act.name || act.title, 120) : cur.name,
          deadline:
            act.deadline === ''
              ? ''
              : isValidDateIso(act.deadline)
                ? act.deadline
                : cur.deadline,
          priority:
            act.priority && VALID_PRIORITIES.has(act.priority) ? act.priority : cur.priority,
          remarks: act.remarks !== undefined ? clampStr(act.remarks, 1000) : cur.remarks,
          progOverride:
            typeof act.progOverride === 'number' && Number.isFinite(act.progOverride)
              ? Math.max(0, Math.min(100, Math.round(act.progOverride)))
              : cur.progOverride,
          updatedAt: now,
        };
        touchedTracker = true;
        pushApplied('tasks', `Updated workstream: ${nextWs[wi].name}`);
        break;
      }

      case 'archive_workstream': {
        const wi = findWorkstreamIndex(nextWs, act.wsId || act.id, act.wsName);
        if (wi < 0) {
          skipped.push('Could not find the workstream to archive.');
          break;
        }
        const archived = act.archived !== undefined ? !!act.archived : true;
        nextWs[wi] = { ...nextWs[wi], archived, updatedAt: now };
        touchedTracker = true;
        pushApplied(
          'tasks',
          `${archived ? 'Archived' : 'Restored'} workstream: ${nextWs[wi].name}`
        );
        break;
      }

      case 'delete_workstream': {
        const wi = findWorkstreamIndex(nextWs, act.wsId || act.id, act.wsName);
        if (wi < 0) {
          skipped.push('Could not find the workstream to delete.');
          break;
        }
        const removed = nextWs[wi];
        nextWs = nextWs.filter((_, idx) => idx !== wi);
        nextWsIdx = Math.min(nextWsIdx, Math.max(0, nextWs.length - 1));
        nextTaskIdx = 0;
        touchedTracker = true;
        pushApplied('tasks', `Deleted workstream: ${removed.name}`);
        break;
      }

      // ── TASKS ────────────────────────────────────────────────────────────────
      case 'add_task': {
        const title = clampStr(act.title || act.name, 200);
        if (!title) {
          skipped.push('Skipped task with no title.');
          break;
        }
        let wi = findWorkstreamIndex(nextWs, act.wsId, act.wsName);
        if (wi < 0) {
          if (nextWs.length === 0) {
            const fallbackWs: Workstream = {
              id: uid(),
              name: clampStr(act.wsName, 120) || 'General',
              deadline: '',
              priority: 'medium',
              progOverride: null,
              remarks: '',
              tasks: [],
              archived: false,
              createdAt: now,
              updatedAt: now,
            };
            nextWs = [fallbackWs];
            wi = 0;
          } else {
            wi = Math.min(Math.max(0, nextWsIdx), nextWs.length - 1);
          }
        }
        const dueRaw = act.due || act.deadline || act.date;
        const newTask: Task = {
          id: uid(),
          title,
          due: isValidDateIso(dueRaw) ? dueRaw : '',
          status: act.status && VALID_STATUSES.has(act.status) ? act.status : 'not-started',
          notes: clampStr(act.notes || act.description, 2000),
          steps: [],
          completedOpen: false,
          createdAt: now,
          updatedAt: now,
        };
        nextWs[wi] = {
          ...nextWs[wi],
          tasks: [...nextWs[wi].tasks, newTask],
          updatedAt: now,
        };
        nextWsIdx = wi;
        nextTaskIdx = nextWs[wi].tasks.length - 1;
        touchedTracker = true;
        pushApplied('tasks', `Added task: ${title} (${nextWs[wi].name})`);
        break;
      }

      case 'update_task': {
        const loc = findTaskLocation(
          nextWs,
          act.taskId || act.id,
          act.wsId,
          act.wsName,
          act.taskTitle
        );
        if (!loc) {
          skipped.push('Could not find the task to update.');
          break;
        }
        const cur = nextWs[loc.wsIdx].tasks[loc.taskIdx];
        const dueRaw = act.due !== undefined ? act.due : act.deadline;
        nextWs[loc.wsIdx].tasks[loc.taskIdx] = {
          ...cur,
          title: act.title || act.name ? clampStr(act.title || act.name, 200) : cur.title,
          due:
            dueRaw === '' ? '' : isValidDateIso(dueRaw) ? dueRaw : cur.due,
          status:
            act.status && VALID_STATUSES.has(act.status) ? act.status : cur.status,
          notes: act.notes !== undefined ? clampStr(act.notes, 2000) : cur.notes,
          updatedAt: now,
        };
        touchedTracker = true;
        pushApplied('tasks', `Updated task: ${nextWs[loc.wsIdx].tasks[loc.taskIdx].title}`);
        break;
      }

      case 'set_task_status': {
        const loc = findTaskLocation(
          nextWs,
          act.taskId || act.id,
          act.wsId,
          act.wsName,
          act.taskTitle
        );
        if (!loc || !act.status || !VALID_STATUSES.has(act.status)) {
          skipped.push('Could not update task status.');
          break;
        }
        const cur = nextWs[loc.wsIdx].tasks[loc.taskIdx];
        nextWs[loc.wsIdx].tasks[loc.taskIdx] = {
          ...cur,
          status: act.status,
          updatedAt: now,
        };
        touchedTracker = true;
        pushApplied('tasks', `Marked "${cur.title}" as ${act.status.replace('-', ' ')}`);
        break;
      }

      case 'delete_task': {
        const loc = findTaskLocation(
          nextWs,
          act.taskId || act.id,
          act.wsId,
          act.wsName,
          act.taskTitle
        );
        if (!loc) {
          skipped.push('Could not find the task to delete.');
          break;
        }
        const removed = nextWs[loc.wsIdx].tasks[loc.taskIdx];
        nextWs[loc.wsIdx].tasks = nextWs[loc.wsIdx].tasks.filter(
          (_, idx) => idx !== loc.taskIdx
        );
        if (nextWsIdx === loc.wsIdx) {
          nextTaskIdx = Math.min(nextTaskIdx, Math.max(0, nextWs[loc.wsIdx].tasks.length - 1));
        }
        touchedTracker = true;
        pushApplied('tasks', `Deleted task: ${removed.title}`);
        break;
      }

      // ── STEPS ────────────────────────────────────────────────────────────────
      case 'add_step': {
        const loc = findTaskLocation(
          nextWs,
          act.taskId,
          act.wsId,
          act.wsName,
          act.taskTitle
        );
        const title = clampStr(act.title || act.name, 200);
        if (!loc || !title) {
          skipped.push('Could not add step (task or title missing).');
          break;
        }
        const remDate = isValidDateIso(act.reminderDate || act.date)
          ? (act.reminderDate || act.date)!
          : null;
        const step: Step = {
          id: uid(),
          title,
          notes: clampStr(act.notes, 1000),
          color: act.color && VALID_STEP_COLORS.has(act.color) ? act.color : null,
          done: !!act.done,
          current: !!act.current,
          reminder: !!(act.reminder || remDate),
          reminderDate: remDate,
          createdAt: now,
          updatedAt: now,
        };
        const task = nextWs[loc.wsIdx].tasks[loc.taskIdx];
        task.steps = [...task.steps, step];
        task.updatedAt = now;
        touchedTracker = true;
        pushApplied('tasks', `Added step "${title}" to ${task.title}`);
        break;
      }

      case 'update_step': {
        let found: { wsIdx: number; taskIdx: number; stepIdx: number } | null = null;
        const targetStepId = act.stepId || act.id;
        if (targetStepId) {
          outer: for (let wi = 0; wi < nextWs.length; wi++) {
            for (let ti = 0; ti < nextWs[wi].tasks.length; ti++) {
              const si = nextWs[wi].tasks[ti].steps.findIndex((s) => s.id === targetStepId);
              if (si >= 0) {
                found = { wsIdx: wi, taskIdx: ti, stepIdx: si };
                break outer;
              }
            }
          }
        }
        if (!found) {
          skipped.push('Could not find the step to update.');
          break;
        }
        const cur = nextWs[found.wsIdx].tasks[found.taskIdx].steps[found.stepIdx];
        const remDate =
          act.reminderDate === ''
            ? null
            : isValidDateIso(act.reminderDate)
              ? act.reminderDate
              : cur.reminderDate;
        nextWs[found.wsIdx].tasks[found.taskIdx].steps[found.stepIdx] = {
          ...cur,
          title: act.title || act.name ? clampStr(act.title || act.name, 200) : cur.title,
          notes: act.notes !== undefined ? clampStr(act.notes, 1000) : cur.notes,
          color: act.color && VALID_STEP_COLORS.has(act.color) ? act.color : cur.color,
          done: act.done !== undefined ? !!act.done : cur.done,
          current: act.current !== undefined ? !!act.current : cur.current,
          reminder: act.reminder !== undefined ? !!act.reminder : cur.reminder,
          reminderDate: remDate,
          updatedAt: now,
        };
        touchedTracker = true;
        pushApplied('tasks', `Updated step: ${nextWs[found.wsIdx].tasks[found.taskIdx].steps[found.stepIdx].title}`);
        break;
      }

      case 'toggle_step_done': {
        const targetStepId = act.stepId || act.id;
        let found: { wsIdx: number; taskIdx: number; stepIdx: number } | null = null;
        if (targetStepId) {
          outer: for (let wi = 0; wi < nextWs.length; wi++) {
            for (let ti = 0; ti < nextWs[wi].tasks.length; ti++) {
              const si = nextWs[wi].tasks[ti].steps.findIndex((s) => s.id === targetStepId);
              if (si >= 0) {
                found = { wsIdx: wi, taskIdx: ti, stepIdx: si };
                break outer;
              }
            }
          }
        }
        if (!found) {
          skipped.push('Could not find the step to update.');
          break;
        }
        const cur = nextWs[found.wsIdx].tasks[found.taskIdx].steps[found.stepIdx];
        const nextDone = act.done !== undefined ? !!act.done : !cur.done;
        nextWs[found.wsIdx].tasks[found.taskIdx].steps[found.stepIdx] = {
          ...cur,
          done: nextDone,
          current: nextDone ? false : cur.current,
          updatedAt: now,
        };
        touchedTracker = true;
        pushApplied('tasks', `${nextDone ? 'Completed' : 'Reopened'} step: ${cur.title}`);
        break;
      }

      case 'delete_step': {
        const targetStepId = act.stepId || act.id;
        let removedTitle = '';
        for (let wi = 0; wi < nextWs.length; wi++) {
          for (let ti = 0; ti < nextWs[wi].tasks.length; ti++) {
            const steps = nextWs[wi].tasks[ti].steps;
            const si = steps.findIndex((s) => s.id === targetStepId);
            if (si >= 0) {
              removedTitle = steps[si].title;
              nextWs[wi].tasks[ti].steps = steps.filter((_, idx) => idx !== si);
              break;
            }
          }
        }
        if (!removedTitle) {
          skipped.push('Could not find the step to delete.');
          break;
        }
        touchedTracker = true;
        pushApplied('tasks', `Deleted step: ${removedTitle}`);
        break;
      }

      // ── CALENDAR ─────────────────────────────────────────────────────────────
      case 'add_calendar_event': {
        const title = clampStr(act.title || act.name, 200);
        if (!title || !isValidDateIso(act.date)) {
          skipped.push('Skipped calendar event missing title or valid date.');
          break;
        }
        const src = clampStr(act.source, 80) || 'Assistant';
        const startTime = isTimeHHMM(act.time) ? act.time.trim() : null;
        const endTime = isTimeHHMM(act.endTime) ? act.endTime.trim() : null;
        const allDay = act.allDay !== undefined ? !!act.allDay : !startTime;
        const newId = uid();
        const ev: IcsEvent = {
          id: newId,
          uid: `${src}::${newId}`,
          title,
          date: act.date,
          endDate: isValidDateIso(act.endDate) && act.endDate > act.date ? act.endDate : null,
          time: allDay ? null : startTime,
          endTime: allDay ? null : endTime,
          allDay,
          location: clampStr(act.location, 200),
          description: clampStr(act.description || act.notes, 1000),
          source: src,
          rrule: null,
          exdates: [],
          rdates: [],
        };
        if (!nextCalMeta[src]) {
          nextCalMeta[src] = { colorKey: 'teal', enabled: true };
        }
        nextIcsEvents.push(ev);
        touchedTracker = true;
        pushApplied(
          'calendar',
          `Added event: ${title} (${act.date}${ev.time ? ` ${ev.time}` : ''})`
        );
        break;
      }

      case 'update_calendar_event': {
        const idx = nextIcsEvents.findIndex((ev) => ev.id === act.id);
        if (idx < 0) {
          skipped.push('Could not find the calendar event to update.');
          break;
        }
        const cur = nextIcsEvents[idx];
        const nextTime =
          act.time === '' ? null : isTimeHHMM(act.time) ? act.time.trim() : cur.time;
        const nextEndTime =
          act.endTime === '' ? null : isTimeHHMM(act.endTime) ? act.endTime.trim() : cur.endTime;
        const nextAllDay = act.allDay !== undefined ? !!act.allDay : cur.allDay;
        nextIcsEvents[idx] = {
          ...cur,
          title: act.title || act.name ? clampStr(act.title || act.name, 200) : cur.title,
          date: isValidDateIso(act.date) ? act.date : cur.date,
          endDate:
            act.endDate === ''
              ? null
              : isValidDateIso(act.endDate)
                ? act.endDate
                : cur.endDate,
          time: nextAllDay ? null : nextTime,
          endTime: nextAllDay ? null : nextEndTime,
          allDay: nextAllDay,
          location: act.location !== undefined ? clampStr(act.location, 200) : cur.location,
          description:
            act.description !== undefined ? clampStr(act.description, 1000) : cur.description,
        };
        touchedTracker = true;
        pushApplied('calendar', `Updated event: ${nextIcsEvents[idx].title}`);
        break;
      }

      case 'delete_calendar_event': {
        const idx = nextIcsEvents.findIndex((ev) => ev.id === act.id);
        if (idx < 0) {
          skipped.push('Could not find the calendar event to delete.');
          break;
        }
        const [removed] = nextIcsEvents.splice(idx, 1);
        touchedTracker = true;
        pushApplied('calendar', `Deleted event: ${removed.title}`);
        break;
      }

      case 'set_meeting_brief': {
        const key = clampStr(act.prepKey, 512);
        const text = clampStr(act.text || act.notes, 4000);
        if (!key || !text) {
          skipped.push('Skipped meeting brief missing key or content.');
          break;
        }
        const existing = nextBriefs[key];
        nextBriefs[key] = {
          text,
          updatedAt: now,
          title: clampStr(act.title, 200) || existing?.title || 'Meeting Brief',
          dateStr: isValidDateIso(act.date) ? act.date : existing?.dateStr || currentDateIso(),
          timeStr: clampStr(act.time, 40) || existing?.timeStr || '',
          calLabel: clampStr(act.source, 80) || existing?.calLabel || 'Calendar',
        };
        touchedTracker = true;
        pushApplied('calendar', `Saved meeting brief: ${nextBriefs[key].title}`);
        break;
      }

      case 'delete_meeting_brief': {
        const key = clampStr(act.prepKey, 512);
        if (!key || !nextBriefs[key]) {
          skipped.push('Could not find the meeting brief to delete.');
          break;
        }
        const title = nextBriefs[key].title;
        delete nextBriefs[key];
        touchedTracker = true;
        pushApplied('calendar', `Deleted meeting brief: ${title}`);
        break;
      }

      case 'toggle_calendar_visibility': {
        const calKey = clampStr(act.calKey, 120);
        if (!calKey) {
          skipped.push('Missing calendar key for visibility toggle.');
          break;
        }
        const prev = nextCalMeta[calKey] || { colorKey: 'teal', enabled: true };
        const enabled = act.enabled !== undefined ? !!act.enabled : !prev.enabled;
        nextCalMeta[calKey] = { ...prev, enabled };
        touchedTracker = true;
        pushApplied(
          'calendar',
          `${enabled ? 'Shown' : 'Hidden'} calendar: ${calKey === '__tracker__' ? 'Task' : calKey}`
        );
        break;
      }
    }
  }

  return {
    nextTrackerData: {
      ...trackerData,
      workstreams: nextWs,
      wsIdx: nextWsIdx,
      taskIdx: nextTaskIdx,
      icsEvents: nextIcsEvents,
      calMeta: nextCalMeta,
      meetingBriefs: nextBriefs,
    },
    nextExpenseData: {
      selectedMonth: nextSelectedMonth,
      entries: nextExpenses,
    },
    touchedTracker,
    touchedExpense,
    applied,
    skipped,
  };
}
