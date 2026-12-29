-- Productivity Tools (Work Tracker) — Supabase Postgres Schema
-- Run this script once in your Supabase Dashboard -> SQL Editor.
-- All tables are scoped by Firebase user_id with Row Level Security (RLS) enabled
-- and no public anon read/write policies. Writes happen exclusively through the
-- authenticated `export-data` Edge Function using the server-side service_role key.

create table if not exists public.user_workspaces (
  user_id text primary key,
  version text,
  ws_idx integer not null default 0,
  task_idx integer not null default 0,
  selected_expense_month text,
  cal_meta jsonb not null default '{}'::jsonb,
  ics_feeds jsonb not null default '[]'::jsonb,
  theme_cfg jsonb not null default '{}'::jsonb,
  exported_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.workstreams (
  user_id text not null,
  id text not null,
  name text not null,
  deadline text,
  priority text not null default 'medium',
  prog_override integer,
  remarks text not null default '',
  archived boolean not null default false,
  sort_order integer not null default 0,
  created_at bigint,
  updated_at bigint,
  primary key (user_id, id)
);

create table if not exists public.tasks (
  user_id text not null,
  id text not null,
  workstream_id text not null,
  title text not null,
  due text,
  status text not null default 'not-started',
  notes text not null default '',
  completed_open boolean not null default false,
  sort_order integer not null default 0,
  created_at bigint,
  updated_at bigint,
  primary key (user_id, id)
);

create index if not exists idx_tasks_user_workstream
  on public.tasks (user_id, workstream_id);

create table if not exists public.task_steps (
  user_id text not null,
  id text not null,
  task_id text not null,
  workstream_id text not null,
  title text not null,
  notes text not null default '',
  color text,
  done boolean not null default false,
  current_step boolean not null default false,
  reminder boolean not null default false,
  reminder_date text,
  sort_order integer not null default 0,
  created_at bigint,
  updated_at bigint,
  primary key (user_id, id)
);

create index if not exists idx_task_steps_user_task
  on public.task_steps (user_id, task_id);

create table if not exists public.calendar_events (
  user_id text not null,
  id text not null,
  uid text,
  title text not null,
  event_date text not null,
  end_date text,
  span_days integer,
  start_time text,
  end_time text,
  all_day boolean not null default false,
  location text not null default '',
  description text not null default '',
  source text not null default '',
  rrule text,
  exdates jsonb not null default '[]'::jsonb,
  rdates jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create index if not exists idx_calendar_events_user_date
  on public.calendar_events (user_id, event_date);

create table if not exists public.meeting_briefs (
  user_id text not null,
  prep_key text not null,
  title text not null default '',
  date_str text not null default '',
  time_str text not null default '',
  cal_label text not null default '',
  text text not null default '',
  updated_at bigint,
  primary key (user_id, prep_key)
);

create table if not exists public.expense_entries (
  user_id text not null,
  id text not null,
  entry_date text not null,
  amount numeric(12, 2) not null,
  category text not null default 'Others',
  remark text not null default '',
  created_at bigint,
  updated_at bigint,
  primary key (user_id, id)
);

create index if not exists idx_expense_entries_user_date
  on public.expense_entries (user_id, entry_date desc);

-- Enable Row Level Security with no public anon policies
alter table public.user_workspaces enable row level security;
alter table public.workstreams enable row level security;
alter table public.tasks enable row level security;
alter table public.task_steps enable row level security;
alter table public.calendar_events enable row level security;
alter table public.meeting_briefs enable row level security;
alter table public.expense_entries enable row level security;

-- Grant access exclusively to the server-side service_role used by export-data
grant usage on schema public to service_role;
grant select, insert, update, delete on
  public.user_workspaces,
  public.workstreams,
  public.tasks,
  public.task_steps,
  public.calendar_events,
  public.meeting_briefs,
  public.expense_entries
to service_role;
