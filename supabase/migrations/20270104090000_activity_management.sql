alter table public.project_settings
  add column if not exists work_days smallint[] not null default '{1,2,3,4,5,6}'
    check (cardinality(work_days) between 1 and 7 and work_days <@ '{1,2,3,4,5,6,7}'::smallint[]);

alter table public.schedule_activities drop constraint if exists schedule_activities_status_check;
update public.schedule_activities set status = 'Completed' where status = 'Complete';
update public.schedule_activities set status = case when coalesce(percent_complete, 0) > 0 then 'In progress' else 'Not started' end where status = 'Delayed';
alter table public.schedule_activities add constraint schedule_activities_status_check
  check (status in ('Not started', 'In progress', 'On hold', 'Completed', 'Cancelled'));

alter table public.schedule_activities
  add column if not exists activity_code text,
  add column if not exists location_id uuid,
  add column if not exists duration_days integer check (duration_days between 0 and 3650),
  add column if not exists actual_start date,
  add column if not exists actual_finish date,
  add column if not exists responsible_user_id uuid references public.users (id) on delete set null;

alter table public.schedule_activities drop constraint if exists schedule_activities_location_fk;
alter table public.schedule_activities add constraint schedule_activities_location_fk
  foreign key (project_id, location_id) references public.locations (project_id, id) on delete restrict;
alter table public.schedule_activities drop constraint if exists schedule_activities_actual_order;
alter table public.schedule_activities add constraint schedule_activities_actual_order
  check ((actual_finish is null or actual_start is not null) and (actual_finish is null or actual_finish >= actual_start));

with numbered as (
  select id, row_number() over (partition by project_id order by start_date, created_at, id) as n
  from public.schedule_activities where activity_code is null
)
update public.schedule_activities activity
set activity_code = 'A-' || lpad(numbered.n::text, 4, '0')
from numbered where numbered.id = activity.id;

update public.schedule_activities
set duration_days = (select count(*) from generate_series(start_date, finish_date, interval '1 day') as d where extract(isodow from d) <> 7)
where duration_days is null;

alter table public.schedule_activities alter column activity_code set not null;
alter table public.schedule_activities alter column duration_days set not null;
alter table public.schedule_activities drop constraint if exists schedule_activities_code_check;
alter table public.schedule_activities add constraint schedule_activities_code_check check (activity_code ~ '^[A-Za-z0-9._-]{1,40}$');
create unique index if not exists schedule_activities_project_code_idx on public.schedule_activities (project_id, activity_code);
create index if not exists schedule_activities_project_wbs_idx on public.schedule_activities (project_id, wbs_node_id);

create or replace function public.set_activity_code()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  next_number integer;
begin
  if new.activity_code is null or trim(new.activity_code) = '' then
    perform pg_advisory_xact_lock(hashtext('activity-code:' || new.project_id::text));
    select coalesce(max((substring(activity_code from '^A-(\d+)$'))::integer), 0) + 1 into next_number
    from public.schedule_activities where project_id = new.project_id;
    new.activity_code := 'A-' || lpad(next_number::text, 4, '0');
  end if;
  if new.duration_days is null then
    new.duration_days := greatest(new.finish_date - new.start_date + 1, 1);
  end if;
  return new;
end;
$$;

drop trigger if exists schedule_activities_set_code on public.schedule_activities;
create trigger schedule_activities_set_code before insert on public.schedule_activities
  for each row execute function public.set_activity_code();

create table if not exists public.activity_resources (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  activity_id uuid not null references public.schedule_activities (id) on delete cascade,
  resource_type text not null check (resource_type in ('labour', 'equipment', 'material')),
  resource_id uuid,
  description text not null default '' check (char_length(description) <= 200),
  quantity numeric(18, 3) not null check (quantity >= 0),
  unit text check (unit is null or char_length(trim(unit)) between 1 and 30),
  created_at timestamptz not null default now(),
  check (resource_id is not null or char_length(trim(description)) > 0)
);
create index if not exists activity_resources_activity_idx on public.activity_resources (activity_id);

alter table public.activity_resources enable row level security;
revoke all on table public.activity_resources from anon, authenticated;
drop policy if exists activity_resources_project_read on public.activity_resources;
create policy activity_resources_project_read on public.activity_resources for select using (public.has_project_permission(project_id, 'schedule_activities.view'));
drop policy if exists activity_resources_project_edit on public.activity_resources;
create policy activity_resources_project_edit on public.activity_resources for all using (public.has_project_permission(project_id, 'schedule_activities.edit')) with check (public.has_project_permission(project_id, 'schedule_activities.edit'));
