create table if not exists public.wbs_packages (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 200),
  description text not null default '' check (char_length(description) <= 1000),
  code text not null check (char_length(trim(code)) between 1 and 200),
  discipline text not null check (discipline in ('Civil', 'Structural', 'Architectural', 'MEP', 'Utilities')),
  area text check (char_length(area) <= 200),
  budget numeric(18, 2) check (budget >= 0),
  start_date date,
  end_date date,
  status text not null default 'Not started' check (status in ('Not started', 'In progress', 'Complete', 'On hold')),
  created_by uuid not null references public.users (id),
  updated_by uuid not null references public.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date is null or start_date is null or end_date >= start_date),
  unique (project_id, code),
  unique (project_id, id)
);

create table if not exists public.schedule_activities (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 200),
  description text not null default '' check (char_length(description) <= 1000),
  wbs_package_id uuid,
  start_date date not null,
  finish_date date not null,
  percent_complete numeric(5, 2) check (percent_complete between 0 and 100),
  responsible text check (char_length(responsible) <= 200),
  status text not null default 'Not started' check (status in ('Not started', 'In progress', 'Complete', 'Delayed')),
  created_by uuid not null references public.users (id),
  updated_by uuid not null references public.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (finish_date >= start_date),
  foreign key (project_id, wbs_package_id) references public.wbs_packages (project_id, id) on delete restrict
);

create table if not exists public.support_requests (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 200),
  description text not null default '' check (char_length(description) <= 1000),
  category text not null check (category in ('Access', 'Data issue', 'How-to', 'Bug')),
  priority text not null check (priority in ('Low', 'Medium', 'High', 'Critical')),
  contact text check (char_length(contact) <= 200),
  status text not null default 'Open' check (status in ('Open', 'In progress', 'Resolved')),
  created_by uuid not null references public.users (id),
  updated_by uuid not null references public.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

do $$
declare
  t text;
begin
  foreach t in array array['wbs_packages', 'schedule_activities', 'support_requests'] loop
    execute format('create index if not exists %1$s_project_updated_idx on public.%1$s (project_id, updated_at desc)', t);
    execute format('create trigger %1$s_set_updated_at before update on public.%1$s for each row execute function public.set_updated_at()', t);
    execute format('alter table public.%s enable row level security', t);
    execute format('revoke all on table public.%s from anon, authenticated', t);
  end loop;
end $$;

create index if not exists schedule_activities_wbs_package_idx on public.schedule_activities (wbs_package_id);

insert into public.wbs_packages (id, project_id, title, description, code, discipline, area, budget, start_date, end_date,
  status, created_by, updated_by, created_at, updated_at)
select id, project_id, title, subtitle, trim(details ->> 'code'), details ->> 'discipline', nullif(trim(details ->> 'area'), ''),
  (details ->> 'budget')::numeric, (details ->> 'start_date')::date, (details ->> 'end_date')::date,
  status, created_by, updated_by, created_at, updated_at
from public.workspace_module_records
where module = 'wbs'
on conflict do nothing;

insert into public.schedule_activities (id, project_id, title, description, wbs_package_id, start_date, finish_date,
  percent_complete, responsible, status, created_by, updated_by, created_at, updated_at)
select r.id, r.project_id, r.title, r.subtitle, w.id, (r.details ->> 'start_date')::date, (r.details ->> 'finish_date')::date,
  (r.details ->> 'percent_complete')::numeric, nullif(trim(r.details ->> 'responsible'), ''),
  r.status, r.created_by, r.updated_by, r.created_at, r.updated_at
from public.workspace_module_records r
left join public.wbs_packages w on w.project_id = r.project_id and w.code = trim(r.details ->> 'wbs_code')
where r.module = 'planning'
on conflict do nothing;

insert into public.support_requests (id, project_id, title, description, category, priority, contact,
  status, created_by, updated_by, created_at, updated_at)
select id, project_id, title, subtitle, details ->> 'category', details ->> 'priority', nullif(trim(details ->> 'contact'), ''),
  status, created_by, updated_by, created_at, updated_at
from public.workspace_module_records
where module = 'help'
on conflict do nothing;

do $$
declare
  left_behind integer;
begin
  select count(*) into left_behind
  from public.workspace_module_records r
  where not exists (select 1 from public.wbs_packages x where x.id = r.id)
    and not exists (select 1 from public.schedule_activities x where x.id = r.id)
    and not exists (select 1 from public.support_requests x where x.id = r.id);
  if left_behind > 0 then
    raise exception '% workspace_module_records rows were not moved; fix them before dropping the table', left_behind;
  end if;
end $$;

drop table public.workspace_module_records;
