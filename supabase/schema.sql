-- Productivity Tools (Work Tracker) — Supabase Postgres Schema & Migration
-- Run this script in Supabase Dashboard -> SQL Editor.
-- All 7 tables use Row Level Security (RLS) scoped to authenticated Supabase users (`auth.uid()::text`).
-- Includes `claim_legacy_workspace()` to automatically migrate rows exported under a legacy Firebase UID
-- once your verified email matches `user_workspaces.owner_email`.

create table if not exists public.user_workspaces (
  user_id text primary key,
  owner_email text,
  version text,
  ws_idx integer not null default 0,
  task_idx integer not null default 0,
  selected_expense_month text,
  cal_meta jsonb not null default '{}'::jsonb,
  ics_feeds jsonb not null default '[]'::jsonb,
  theme_cfg jsonb not null default '{}'::jsonb,
  last_auto_sync bigint,
  exported_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Safe additive migrations for existing tables created by the earlier export schema
alter table public.user_workspaces
  add column if not exists owner_email text;

alter table public.user_workspaces
  add column if not exists last_auto_sync bigint;

create index if not exists idx_user_workspaces_owner_email
  on public.user_workspaces (lower(owner_email));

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

-- Enable Row Level Security (no public anon access policies)
alter table public.user_workspaces enable row level security;
alter table public.workstreams enable row level security;
alter table public.tasks enable row level security;
alter table public.task_steps enable row level security;
alter table public.calendar_events enable row level security;
alter table public.meeting_briefs enable row level security;
alter table public.expense_entries enable row level security;

-- Grant authenticated role direct table permissions (RLS still filters every row by auth.uid()::text)
grant usage on schema public to authenticated;
grant select, insert, update, delete on
  public.user_workspaces,
  public.workstreams,
  public.tasks,
  public.task_steps,
  public.calendar_events,
  public.meeting_briefs,
  public.expense_entries
to authenticated;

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

-- Idempotent RLS policies: authenticated users can only read & write their own rows
drop policy if exists "Users manage own user_workspaces" on public.user_workspaces;
create policy "Users manage own user_workspaces"
  on public.user_workspaces
  for all
  to authenticated
  using (user_id = auth.uid()::text)
  with check (user_id = auth.uid()::text);

drop policy if exists "Users manage own workstreams" on public.workstreams;
create policy "Users manage own workstreams"
  on public.workstreams
  for all
  to authenticated
  using (user_id = auth.uid()::text)
  with check (user_id = auth.uid()::text);

drop policy if exists "Users manage own tasks" on public.tasks;
create policy "Users manage own tasks"
  on public.tasks
  for all
  to authenticated
  using (user_id = auth.uid()::text)
  with check (user_id = auth.uid()::text);

drop policy if exists "Users manage own task_steps" on public.task_steps;
create policy "Users manage own task_steps"
  on public.task_steps
  for all
  to authenticated
  using (user_id = auth.uid()::text)
  with check (user_id = auth.uid()::text);

drop policy if exists "Users manage own calendar_events" on public.calendar_events;
create policy "Users manage own calendar_events"
  on public.calendar_events
  for all
  to authenticated
  using (user_id = auth.uid()::text)
  with check (user_id = auth.uid()::text);

drop policy if exists "Users manage own meeting_briefs" on public.meeting_briefs;
create policy "Users manage own meeting_briefs"
  on public.meeting_briefs
  for all
  to authenticated
  using (user_id = auth.uid()::text)
  with check (user_id = auth.uid()::text);

drop policy if exists "Users manage own expense_entries" on public.expense_entries;
create policy "Users manage own expense_entries"
  on public.expense_entries
  for all
  to authenticated
  using (user_id = auth.uid()::text)
  with check (user_id = auth.uid()::text);

-- Atomic verified-email migration RPC: reassigns legacy exported rows (old Firebase UID -> Supabase UUID)
create or replace function public.claim_legacy_workspace()
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_uid text;
  v_email text;
  v_confirmed boolean;
  v_legacy_uid text;
  v_ws_count integer := 0;
  v_exp_count integer := 0;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  v_uid := auth.uid()::text;
  v_email := lower(trim(coalesce(auth.jwt() ->> 'email', '')));

  if v_email = '' then
    return jsonb_build_object('claimed', false, 'reason', 'missing_email');
  end if;

  select exists (
    select 1
    from auth.users u
    where u.id = auth.uid()
      and lower(trim(coalesce(u.email, ''))) = v_email
      and u.email_confirmed_at is not null
  ) into v_confirmed;

  if not coalesce(v_confirmed, false) then
    return jsonb_build_object('claimed', false, 'reason', 'email_not_verified');
  end if;

  if exists (select 1 from public.user_workspaces where user_id = v_uid) then
    return jsonb_build_object('claimed', false, 'reason', 'already_exists');
  end if;

  select user_id
  into v_legacy_uid
  from public.user_workspaces
  where lower(trim(coalesce(owner_email, ''))) = v_email
    and user_id <> v_uid
  order by updated_at desc nulls last
  limit 1;

  if v_legacy_uid is null then
    return jsonb_build_object('claimed', false, 'reason', 'not_found');
  end if;

  update public.user_workspaces
  set user_id = v_uid,
      owner_email = v_email,
      updated_at = now()
  where user_id = v_legacy_uid;

  update public.workstreams
  set user_id = v_uid
  where user_id = v_legacy_uid;
  get diagnostics v_ws_count = row_count;

  update public.tasks
  set user_id = v_uid
  where user_id = v_legacy_uid;

  update public.task_steps
  set user_id = v_uid
  where user_id = v_legacy_uid;

  update public.calendar_events
  set user_id = v_uid
  where user_id = v_legacy_uid;

  update public.meeting_briefs
  set user_id = v_uid
  where user_id = v_legacy_uid;

  update public.expense_entries
  set user_id = v_uid
  where user_id = v_legacy_uid;
  get diagnostics v_exp_count = row_count;

  return jsonb_build_object(
    'claimed', true,
    'workstreams', v_ws_count,
    'expenses', v_exp_count
  );
end;
$$;

revoke all on function public.claim_legacy_workspace() from public, anon;
grant execute on function public.claim_legacy_workspace() to authenticated;

-- REQUIRED ONE-TIME BACKFILL for rows exported before this migration:
-- Link your previously exported workspace row to your sign-in email so auto-migration matches it:
-- update public.user_workspaces set owner_email = 'your-email@example.com' where owner_email is null;
