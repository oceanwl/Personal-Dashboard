import type { PriorityLevel, Step, Task, TaskStatus, Workstream } from '../types/tracker';

export function uid(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

export function toDateStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function fmtD(d: string | null | undefined): string {
  if (!d) return '';
  return new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function fmtDShort(d: string | null | undefined): string {
  if (!d) return '';
  return new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
  });
}

export function dLeft(d: string | null | undefined): number | null {
  if (!d) return null;
  const t = new Date();
  t.setHours(0, 0, 0, 0);
  return Math.round((new Date(`${d}T00:00:00`).getTime() - t.getTime()) / 86400000);
}

export function isOD(d: string | null | undefined): boolean {
  const diff = dLeft(d);
  return diff !== null && diff < 0;
}

export function remDateLabel(d: string | null | undefined): {
  text: string;
  tone: 'ov' | 'today' | 'soon' | 'fut' | 'none';
} {
  if (!d) return { text: 'No date', tone: 'none' };
  const diff = dLeft(d);
  if (diff === null) return { text: 'No date', tone: 'none' };
  if (diff < 0) return { text: `${Math.abs(diff)}d overdue`, tone: 'ov' };
  if (diff === 0) return { text: 'Today', tone: 'today' };
  if (diff === 1) return { text: 'Tomorrow', tone: 'soon' };
  if (diff <= 7) return { text: `In ${diff} days`, tone: 'soon' };
  return { text: fmtD(d), tone: 'fut' };
}

export function calcProg(ws: Workstream): number {
  if (ws.progOverride != null) return ws.progOverride;
  const all = (ws.tasks || []).flatMap((t) => t.steps || []);
  return all.length ? Math.round((all.filter((s) => s.done).length / all.length) * 100) : 0;
}

export function wsStatusSummary(ws: Workstream): string {
  const tasks = ws.tasks || [];
  if (!tasks.length) return 'No tasks';
  const ip = tasks.filter((t) => t.status === 'in-progress').length;
  const done = tasks.filter((t) => t.status === 'done').length;
  const tot = tasks.length;
  if (done === tot) return `All ${tot} complete`;
  if (ip > 0) return `${ip}/${tot} in progress`;
  return `${done}/${tot} done`;
}

export interface FocusItem {
  taskId: string;
  taskTitle: string;
  stepTitle: string | null;
}

export function getWsFocus(ws: Workstream): FocusItem[] {
  const items: FocusItem[] = [];
  (ws.tasks || []).forEach((task) => {
    if (task.status === 'done') return;
    const steps = task.steps || [];
    const curr = steps.filter((s) => s.current && !s.done);
    if (curr.length) {
      curr.forEach((s) => items.push({ taskId: task.id, taskTitle: task.title, stepTitle: s.title }));
    } else {
      const next = steps.find((s) => !s.done);
      if (next) {
        items.push({ taskId: task.id, taskTitle: task.title, stepTitle: next.title });
      } else if (!steps.length && task.status === 'in-progress') {
        items.push({ taskId: task.id, taskTitle: task.title, stepTitle: null });
      }
    }
  });
  return items;
}

export interface ReminderEntry {
  step: Step;
  task: Task;
  ws: Workstream;
}

export function getAllReminders(workstreams: Workstream[]): ReminderEntry[] {
  const items: ReminderEntry[] = [];
  workstreams.forEach((ws) => {
    if (ws.archived) return;
    (ws.tasks || []).forEach((task) => {
      (task.steps || [])
        .filter((s) => s.reminder && !s.done)
        .forEach((step) => items.push({ step, task, ws }));
    });
  });
  items.sort((a, b) => {
    const ad = a.step.reminderDate;
    const bd = b.step.reminderDate;
    if (!ad && !bd) return 0;
    if (!ad) return 1;
    if (!bd) return -1;
    return new Date(ad).getTime() - new Date(bd).getTime();
  });
  return items;
}

export const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export const DAYS_SHORT = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
export const DAYS_WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export const PRIORITY_LABEL: Record<PriorityLevel, string> = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

export const PRIORITY_COLOR_VAR: Record<PriorityLevel, string> = {
  critical: 'var(--crit)',
  high: 'var(--high)',
  medium: 'var(--med)',
  low: 'var(--accent)',
};

export const STATUS_LABEL: Record<TaskStatus, string> = {
  'not-started': 'Not started',
  'in-progress': 'In progress',
  done: 'Done',
};
