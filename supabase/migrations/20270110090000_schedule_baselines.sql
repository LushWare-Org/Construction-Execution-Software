create table if not exists public.schedule_baselines (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  note text check (note is null or char_length(note) <= 1000),
  planned_start date,
  planned_finish date,
  activity_count integer not null default 0,
  created_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists schedule_baselines_project_idx on public.schedule_baselines (project_id, created_at desc);

create table if not exists public.schedule_baseline_activities (
  baseline_id uuid not null references public.schedule_baselines (id) on delete cascade,
  activity_id uuid not null references public.schedule_activities (id) on delete cascade,
  start_date date not null,
  finish_date date not null,
  duration_days integer,
  primary key (baseline_id, activity_id)
);

create index if not exists schedule_baseline_activities_activity_idx on public.schedule_baseline_activities (activity_id);

alter table public.schedule_baselines enable row level security;
revoke all on table public.schedule_baselines from anon, authenticated;
drop policy if exists schedule_baselines_project_read on public.schedule_baselines;
create policy schedule_baselines_project_read on public.schedule_baselines for select using (public.has_project_permission(project_id, 'schedule_activities.view'));
drop policy if exists schedule_baselines_project_approve on public.schedule_baselines;
create policy schedule_baselines_project_approve on public.schedule_baselines for all using (public.has_project_permission(project_id, 'schedule_activities.approve')) with check (public.has_project_permission(project_id, 'schedule_activities.approve'));

alter table public.schedule_baseline_activities enable row level security;
revoke all on table public.schedule_baseline_activities from anon, authenticated;
drop policy if exists schedule_baseline_activities_read on public.schedule_baseline_activities;
create policy schedule_baseline_activities_read on public.schedule_baseline_activities for select using (
  exists (select 1 from public.schedule_baselines base where base.id = baseline_id and public.has_project_permission(base.project_id, 'schedule_activities.view')));
