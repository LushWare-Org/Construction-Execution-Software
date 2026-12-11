create table if not exists public.progress_entries (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 200),
  description text not null default '' check (char_length(description) <= 1000),
  report_date date not null,
  wbs_code text check (char_length(wbs_code) <= 200),
  planned_qty numeric(18, 3) check (planned_qty >= 0),
  actual_qty numeric(18, 3) not null check (actual_qty >= 0),
  unit text not null check (char_length(trim(unit)) between 1 and 200),
  percent_complete numeric(5, 2) check (percent_complete between 0 and 100),
  status text not null default 'Draft' check (status in ('Draft', 'Submitted', 'Approved')),
  created_by uuid not null references public.users (id),
  updated_by uuid not null references public.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.site_issues (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 200),
  description text not null default '' check (char_length(description) <= 1000),
  type text not null check (type in ('RFI', 'Site issue', 'Safety observation', 'Request')),
  priority text not null check (priority in ('Low', 'Medium', 'High', 'Critical')),
  raised_by text check (char_length(raised_by) <= 200),
  assigned_to text check (char_length(assigned_to) <= 200),
  due_date date,
  status text not null default 'Open' check (status in ('Open', 'Response due', 'Answered', 'Closed')),
  created_by uuid not null references public.users (id),
  updated_by uuid not null references public.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.inspections (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 200),
  description text not null default '' check (char_length(description) <= 1000),
  inspection_type text not null check (inspection_type in ('Hold point', 'Witness point', 'Surveillance', 'Handover')),
  location text not null check (char_length(trim(location)) between 1 and 200),
  inspector text check (char_length(inspector) <= 200),
  inspection_date date not null,
  defects numeric(18, 3) check (defects >= 0),
  status text not null default 'Scheduled' check (status in ('Scheduled', 'Passed', 'Failed', 'Re-inspection')),
  created_by uuid not null references public.users (id),
  updated_by uuid not null references public.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

do $$
declare
  t text;
begin
  foreach t in array array['progress_entries', 'site_issues', 'inspections'] loop
    execute format('create index if not exists %1$s_project_updated_idx on public.%1$s (project_id, updated_at desc)', t);
    execute format('create trigger %1$s_set_updated_at before update on public.%1$s for each row execute function public.set_updated_at()', t);
    execute format('alter table public.%s enable row level security', t);
    execute format('revoke all on table public.%s from anon, authenticated', t);
  end loop;
end $$;

insert into public.progress_entries (id, project_id, title, description, report_date, wbs_code, planned_qty, actual_qty, unit,
  percent_complete, status, created_by, updated_by, created_at, updated_at)
select id, project_id, title, subtitle, (details ->> 'report_date')::date, nullif(trim(details ->> 'wbs_code'), ''),
  (details ->> 'planned_qty')::numeric, coalesce((details ->> 'actual_qty')::numeric, 0), coalesce(nullif(trim(details ->> 'unit'), ''), 'nr'),
  (details ->> 'percent_complete')::numeric, status, created_by, updated_by, created_at, updated_at
from public.workspace_module_records
where module = 'progress'
on conflict (id) do nothing;

insert into public.site_issues (id, project_id, title, description, type, priority, raised_by, assigned_to, due_date,
  status, created_by, updated_by, created_at, updated_at)
select id, project_id, title, subtitle, details ->> 'type', details ->> 'priority', nullif(trim(details ->> 'raised_by'), ''),
  nullif(trim(details ->> 'assigned_to'), ''), (details ->> 'due_date')::date, status, created_by, updated_by, created_at, updated_at
from public.workspace_module_records
where module = 'coordination'
on conflict (id) do nothing;

insert into public.inspections (id, project_id, title, description, inspection_type, location, inspector, inspection_date, defects,
  status, created_by, updated_by, created_at, updated_at)
select id, project_id, title, subtitle, details ->> 'inspection_type', details ->> 'location', nullif(trim(details ->> 'inspector'), ''),
  (details ->> 'inspection_date')::date, (details ->> 'defects')::numeric, status, created_by, updated_by, created_at, updated_at
from public.workspace_module_records
where module = 'quality'
on conflict (id) do nothing;

delete from public.workspace_module_records where module in ('progress', 'coordination', 'quality');

alter table public.workspace_module_records drop constraint if exists workspace_module_records_module_check;
alter table public.workspace_module_records add constraint workspace_module_records_module_check check (module in (
  'wbs', 'planning', 'reports', 'help'
));
