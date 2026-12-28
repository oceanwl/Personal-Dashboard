import type { ExpenseCategory, ExpenseData } from './expense';
import type { PriorityLevel, StepColor, TaskStatus, TrackerData } from './tracker';

export type AssistantDomain = 'task' | 'calendar' | 'expense';

export type AssistantAction =
  // ── Task Agent actions ────────────────────────────────────────────────────
  | {
      id: string;
      domain: 'task';
      kind: 'create_workstream';
      summary: string;
      destructive?: false;
      payload: {
        name: string;
        deadline?: string;
        priority?: PriorityLevel;
        remarks?: string;
      };
    }
  | {
      id: string;
      domain: 'task';
      kind: 'update_workstream';
      summary: string;
      destructive?: false;
      payload: {
        workstreamId?: string;
        workstreamName?: string;
        name?: string;
        deadline?: string;
        priority?: PriorityLevel;
        remarks?: string;
        archived?: boolean;
      };
    }
  | {
      id: string;
      domain: 'task';
      kind: 'delete_workstream';
      summary: string;
      destructive: true;
      payload: {
        workstreamId?: string;
        workstreamName?: string;
      };
    }
  | {
      id: string;
      domain: 'task';
      kind: 'create_task';
      summary: string;
      destructive?: false;
      payload: {
        workstreamId?: string;
        workstreamName?: string;
        title: string;
        due?: string;
        status?: TaskStatus;
        notes?: string;
      };
    }
  | {
      id: string;
      domain: 'task';
      kind: 'update_task';
      summary: string;
      destructive?: false;
      payload: {
        workstreamId?: string;
        workstreamName?: string;
        taskId?: string;
        taskTitle?: string;
        title?: string;
        due?: string;
        status?: TaskStatus;
        notes?: string;
      };
    }
  | {
      id: string;
      domain: 'task';
      kind: 'delete_task';
      summary: string;
      destructive: true;
      payload: {
        workstreamId?: string;
        workstreamName?: string;
        taskId?: string;
        taskTitle?: string;
      };
    }
  | {
      id: string;
      domain: 'task';
      kind: 'create_step';
      summary: string;
      destructive?: false;
      payload: {
        workstreamId?: string;
        workstreamName?: string;
        taskId?: string;
        taskTitle?: string;
        title: string;
        notes?: string;
        color?: StepColor;
        reminder?: boolean;
        reminderDate?: string | null;
        current?: boolean;
      };
    }
  | {
      id: string;
      domain: 'task';
      kind: 'update_step';
      summary: string;
      destructive?: false;
      payload: {
        workstreamId?: string;
        workstreamName?: string;
        taskId?: string;
        taskTitle?: string;
        stepId?: string;
        stepTitle?: string;
        title?: string;
        notes?: string;
        done?: boolean;
        current?: boolean;
        reminder?: boolean;
        reminderDate?: string | null;
        color?: StepColor;
      };
    }
  | {
      id: string;
      domain: 'task';
      kind: 'delete_step';
      summary: string;
      destructive: true;
      payload: {
        workstreamId?: string;
        workstreamName?: string;
        taskId?: string;
        taskTitle?: string;
        stepId?: string;
        stepTitle?: string;
      };
    }
  // ── Calendar Agent actions ────────────────────────────────────────────────
  | {
      id: string;
      domain: 'calendar';
      kind: 'create_calendar_event';
      summary: string;
      destructive?: false;
      payload: {
        title: string;
        date: string;
        endDate?: string | null;
        time?: string | null;
        endTime?: string | null;
        allDay?: boolean;
        location?: string;
        description?: string;
        source?: string;
      };
    }
  | {
      id: string;
      domain: 'calendar';
      kind: 'update_calendar_event';
      summary: string;
      destructive?: false;
      payload: {
        eventId?: string;
        eventTitle?: string;
        title?: string;
        date?: string;
        endDate?: string | null;
        time?: string | null;
        endTime?: string | null;
        allDay?: boolean;
        location?: string;
        description?: string;
      };
    }
  | {
      id: string;
      domain: 'calendar';
      kind: 'delete_calendar_event';
      summary: string;
      destructive: true;
      payload: {
        eventId?: string;
        eventTitle?: string;
      };
    }
  | {
      id: string;
      domain: 'calendar';
      kind: 'save_meeting_brief';
      summary: string;
      destructive?: false;
      payload: {
        briefKey?: string;
        title: string;
        dateStr: string;
        timeStr?: string;
        calLabel?: string;
        text: string;
      };
    }
  | {
      id: string;
      domain: 'calendar';
      kind: 'delete_meeting_brief';
      summary: string;
      destructive: true;
      payload: {
        briefKey?: string;
        title?: string;
      };
    }
  // ── Expense Agent actions ─────────────────────────────────────────────────
  | {
      id: string;
      domain: 'expense';
      kind: 'add_expense_entry';
      summary: string;
      destructive?: false;
      payload: {
        date: string;
        amount: number;
        category?: ExpenseCategory;
        remark?: string;
      };
    }
  | {
      id: string;
      domain: 'expense';
      kind: 'update_expense_entry';
      summary: string;
      destructive?: false;
      payload: {
        entryId?: string;
        matchRemark?: string;
        date?: string;
        amount?: number;
        category?: ExpenseCategory;
        remark?: string;
      };
    }
  | {
      id: string;
      domain: 'expense';
      kind: 'delete_expense_entry';
      summary: string;
      destructive: true;
      payload: {
        entryId?: string;
        matchRemark?: string;
      };
    };

export interface AssistantActionResult {
  action: AssistantAction;
  status: 'applied' | 'pending' | 'dismissed' | 'failed';
  error?: string;
}

export interface AssistantUndoSnapshot {
  tracker?: TrackerData;
  expenses?: ExpenseData;
}

export interface AssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: number;
  agentsUsed?: string[];
  actionResults?: AssistantActionResult[];
  undone?: boolean;
  error?: boolean;
}

export interface AssistantHistoryTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface AssistantWorkspaceSnapshot {
  todayIso: string;
  timezone: string;
  workstreams: Array<{
    id: string;
    name: string;
    deadline: string;
    priority: PriorityLevel;
    archived: boolean;
    remarks: string;
    tasks: Array<{
      id: string;
      title: string;
      due: string;
      status: TaskStatus;
      notes: string;
      steps: Array<{
        id: string;
        title: string;
        notes: string;
        done: boolean;
        current: boolean;
        reminder: boolean;
        reminderDate: string | null;
      }>;
    }>;
  }>;
  calendarEvents: Array<{
    id: string;
    title: string;
    date: string;
    endDate: string | null;
    time: string | null;
    endTime: string | null;
    allDay: boolean;
    location: string;
    description: string;
    source: string;
  }>;
  meetingBriefs: Array<{
    key: string;
    title: string;
    dateStr: string;
    timeStr: string;
    calLabel: string;
    text: string;
    updatedAt: number;
  }>;
  expenses: {
    selectedMonth: string;
    entries: Array<{
      id: string;
      date: string;
      amount: number;
      category: ExpenseCategory;
      remark: string;
      createdAt: number;
    }>;
  };
}

export interface AssistantApiResponse {
  reply: string;
  agentsUsed: string[];
  actions: AssistantAction[];
}
