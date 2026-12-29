export type PriorityLevel = 'critical' | 'high' | 'medium' | 'low';
export type TaskStatus = 'not-started' | 'in-progress' | 'done';
export type StepColor =
  | 'red'
  | 'orange'
  | 'amber'
  | 'lime'
  | 'green'
  | 'teal'
  | 'blue'
  | 'violet'
  | 'pink'
  | null;

export interface Step {
  id: string;
  title: string;
  notes: string;
  color: StepColor;
  done: boolean;
  current: boolean;
  reminder: boolean;
  reminderDate: string | null;
  createdAt?: number;
  updatedAt?: number;
}

export interface Task {
  id: string;
  title: string;
  due: string;
  status: TaskStatus;
  notes: string;
  steps: Step[];
  completedOpen: boolean;
  createdAt?: number;
  updatedAt?: number;
}

export interface Workstream {
  id: string;
  name: string;
  deadline: string;
  priority: PriorityLevel;
  progOverride: number | null;
  remarks: string;
  tasks: Task[];
  archived: boolean;
  createdAt?: number;
  updatedAt?: number;
}

export interface IcsEvent {
  id: string;
  uid: string;
  title: string;
  date: string;
  endDate: string | null;
  spanDays?: number;
  time: string | null;
  endTime: string | null;
  allDay: boolean;
  location: string;
  description: string;
  source: string;
  rrule: string | null;
  exdates: string[];
  rdates?: string[];
}

export interface IcsFeed {
  id: string;
  name: string;
  customName?: string;
  url: string;
  syncedSource?: string;
  enabled: boolean;
}

export interface CalMetaEntry {
  colorKey: string;
  enabled: boolean;
}

export interface MeetingBrief {
  text: string;
  updatedAt: number;
  title: string;
  dateStr: string;
  timeStr: string;
  calLabel: string;
}

export type ThemeMode = 'light' | 'dark' | 'system';
export type DarkPreset = 'midnight' | 'obsidian' | 'nordic' | 'espresso';
export type AccentKey = 'indigo' | 'violet' | 'ocean' | 'emerald' | 'rose' | 'amber';

export interface ThemeConfig {
  mode: ThemeMode;
  darkPreset: DarkPreset;
  accent: AccentKey;
}

export type TaskLayout = 'focus' | 'stack';
export type AppTab = 'tracker' | 'calendar' | 'expense' | 'assistant';
export type MobileTab = 'tasks' | 'calendar' | 'expense' | 'assistant';

export interface TrackerData {
  version?: string;
  exportedAt?: string;
  workstreams: Workstream[];
  icsEvents: IcsEvent[];
  calMeta: Record<string, CalMetaEntry>;
  icsFeeds: IcsFeed[];
  meetingBriefs: Record<string, MeetingBrief>;
  lastAutoSync?: number | null;
  wsIdx: number;
  taskIdx: number;
  sidebarOpen: boolean;
  archiveOpen: boolean;
  remindersOpen: boolean;
  taskLayout: TaskLayout;
  themeCfg: ThemeConfig;
}

export interface FilterState {
  query: string;
  status: 'all' | TaskStatus;
  priority: 'all' | PriorityLevel;
  due: 'all' | 'overdue' | 'today' | 'week' | 'rem' | 'nodate';
  scope: 'all' | 'current';
  barOpen: boolean;
}

export interface CalendarAgendaItem {
  kind: 'ws' | 'task' | 'rem' | 'ics';
  baseKey: string;
  prepKey: string;
  calKey: string;
  calLabel: string;
  dateStr: string;
  title: string;
  rawTitle: string;
  sub: string;
  timeSort: string;
  wsId?: string;
  taskId?: string;
  stepId?: string;
  icsId?: string;
  status?: TaskStatus;
  done?: boolean;
  time?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  allDay?: boolean;
  isRecurring?: boolean;
  location?: string;
  description?: string;
}

export interface DragContext {
  type: 'ws' | 'task' | 'step';
  wsId: string;
  taskId?: string;
  stepId?: string;
}
