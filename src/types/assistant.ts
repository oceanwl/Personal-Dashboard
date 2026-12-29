import type { ExpenseCategory } from './expense';
import type { AppTab, MobileTab, PriorityLevel, StepColor, TaskStatus } from './tracker';

export type AssistantModelId =
  | 'gemini-3.5-flash-lite'
  | 'gemini-helium'
  | 'gemini-4-hydrogen';

export const DEFAULT_ASSISTANT_MODEL: AssistantModelId = 'gemini-3.5-flash-lite';

export interface AssistantModelOption {
  id: AssistantModelId;
  label: string;
  hint: string;
}

export const ASSISTANT_MODEL_OPTIONS: AssistantModelOption[] = [
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash Lite', hint: 'Fastest · Default' },
  { id: 'gemini-helium', label: 'Gemini Helium', hint: 'Balanced · Flash' },
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen', hint: 'Standard Gemini 4' },
];

export function isAssistantModelId(value: unknown): value is AssistantModelId {
  return (
    value === 'gemini-3.5-flash-lite' ||
    value === 'gemini-helium' ||
    value === 'gemini-4-hydrogen'
  );
}

export type AssistantActionType =
  | 'add_expense'
  | 'update_expense'
  | 'delete_expense'
  | 'set_expense_month'
  | 'add_workstream'
  | 'update_workstream'
  | 'delete_workstream'
  | 'archive_workstream'
  | 'add_task'
  | 'update_task'
  | 'delete_task'
  | 'set_task_status'
  | 'add_step'
  | 'update_step'
  | 'delete_step'
  | 'toggle_step_done'
  | 'add_calendar_event'
  | 'update_calendar_event'
  | 'delete_calendar_event'
  | 'set_meeting_brief'
  | 'delete_meeting_brief'
  | 'toggle_calendar_visibility';

export interface AssistantAction {
  type: AssistantActionType;
  id?: string;
  wsId?: string;
  wsName?: string;
  taskId?: string;
  taskTitle?: string;
  stepId?: string;
  title?: string;
  name?: string;
  date?: string;
  endDate?: string;
  time?: string;
  endTime?: string;
  amount?: number;
  category?: ExpenseCategory;
  remark?: string;
  month?: string;
  deadline?: string;
  due?: string;
  priority?: PriorityLevel;
  status?: TaskStatus;
  notes?: string;
  remarks?: string;
  progOverride?: number;
  color?: Exclude<StepColor, null>;
  done?: boolean;
  current?: boolean;
  reminder?: boolean;
  reminderDate?: string;
  archived?: boolean;
  allDay?: boolean;
  location?: string;
  description?: string;
  source?: string;
  prepKey?: string;
  text?: string;
  calKey?: string;
  enabled?: boolean;
}

export interface AppliedActionSummary {
  id: string;
  tab: 'expense' | 'tasks' | 'calendar';
  label: string;
  targetAppTab: AppTab;
  targetMobileTab: MobileTab;
}

export interface AssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: number;
  appliedActions?: AppliedActionSummary[];
  skippedActions?: string[];
  isError?: boolean;
  model?: AssistantModelId;
}
