-- Configurable roles and permissions, with legacy project roles retained during migration.

create table if not exists public.roles (
  id uuid primary key default gen_random_uuid(),
  key text not null unique check (char_length(trim(key)) between 1 and 100),
  name text not null check (char_length(trim(name)) between 1 and 200),
  scope text not null check (scope in ('company', 'project')),
  system boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger roles_set_updated_at
  before update on public.roles
  for each row execute function public.set_updated_at();

create table if not exists public.role_permissions (
  role_id uuid not null references public.roles (id) on delete cascade,
  permission text not null check (permission ~ '^[a-z][a-z0-9_]*\.(view|create|edit|delete|approve|admin)$'),
  primary key (role_id, permission)
);

create table if not exists public.user_roles (
  user_id uuid not null references public.users (id) on delete cascade,
  role_id uuid not null references public.roles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, role_id)
);

alter table public.project_memberships
  add column if not exists role_id uuid references public.roles (id) on delete restrict;

create index if not exists project_memberships_role_idx on public.project_memberships (role_id);

insert into public.roles (key, name, scope, system) values
  ('company_admin', 'Company admin', 'company', true),
  ('project_manager', 'Project manager', 'project', true),
  ('planner', 'Planner', 'project', true),
  ('site_engineer', 'Site engineer', 'project', true),
  ('foreman', 'Foreman', 'project', true),
  ('qa_qc', 'QA/QC', 'project', true),
  ('procurement', 'Procurement', 'project', true),
  ('cost_controller', 'Cost controller', 'project', true),
  ('viewer', 'Viewer', 'project', true)
on conflict (key) do update set name = excluded.name, scope = excluded.scope, system = excluded.system;

update public.project_memberships as membership
set role_id = role.id
from public.roles as role
where membership.role_id is null
  and role.key = case membership.role
    when 'owner' then 'project_manager'
    when 'manager' then 'project_manager'
    when 'contributor' then 'site_engineer'
    when 'viewer' then 'viewer'
  end;

insert into public.user_roles (user_id, role_id)
select users.id, role.id
from public.users users
join public.roles role on role.key = 'company_admin'
where users.role = 'admin'
on conflict do nothing;

create or replace function public.add_project_creator_as_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.created_by is not null then
    insert into public.project_memberships (project_id, user_id, role, role_id)
    select new.id, new.created_by, 'owner', id
    from public.roles
    where key = 'project_manager'
    on conflict (project_id, user_id) do nothing;
  end if;
  return new;
end;
$$;

with role_permissions(role_key, permission) as (
  values
    ('company_admin', 'projects.view'), ('company_admin', 'projects.create'), ('company_admin', 'projects.edit'), ('company_admin', 'projects.delete'), ('company_admin', 'projects.admin'),
    ('company_admin', 'project_memberships.view'), ('company_admin', 'project_memberships.create'), ('company_admin', 'project_memberships.edit'), ('company_admin', 'project_memberships.delete'), ('company_admin', 'project_memberships.admin'),
    ('project_manager', 'projects.view'), ('project_manager', 'projects.edit'), ('project_manager', 'projects.admin'),
    ('project_manager', 'project_memberships.view'), ('project_manager', 'project_memberships.create'), ('project_manager', 'project_memberships.edit'), ('project_manager', 'project_memberships.delete'), ('project_manager', 'project_memberships.admin'),
    ('viewer', 'projects.view'), ('viewer', 'project_memberships.view')
)
insert into public.role_permissions (role_id, permission)
select role.id, permission
from role_permissions
join public.roles role on role.key = role_key
on conflict do nothing;

with modules(module) as (
  values
    ('wbs_packages'), ('schedule_activities'), ('support_requests'),
    ('progress_entries'), ('site_issues'), ('inspections'),
    ('suppliers'), ('purchase_orders'), ('deliveries'), ('crews'), ('attendance'), ('equipment'), ('service_records'), ('cost_items'),
    ('work_orders')
), actions(action) as (
  values ('view'), ('create'), ('edit'), ('delete'), ('approve')
), role_permissions(role_key, module, action) as (
  select 'project_manager', module, action from modules cross join actions
  union all
  select 'planner', module, action from modules cross join actions
    where module in ('wbs_packages', 'schedule_activities', 'work_orders', 'progress_entries')
  union all
  select 'site_engineer', module, action from modules cross join actions
    where module in ('wbs_packages', 'schedule_activities', 'work_orders', 'progress_entries', 'site_issues', 'inspections', 'equipment')
  union all
  select 'foreman', module, action from modules cross join actions
    where module in ('work_orders', 'progress_entries', 'attendance', 'equipment')
  union all
  select 'qa_qc', module, action from modules cross join actions
    where module in ('work_orders', 'progress_entries', 'site_issues', 'inspections')
  union all
  select 'procurement', module, action from modules cross join actions
    where module in ('suppliers', 'purchase_orders', 'deliveries', 'crews', 'equipment', 'cost_items')
  union all
  select 'cost_controller', module, action from modules cross join actions
    where module in ('wbs_packages', 'work_orders', 'purchase_orders', 'cost_items')
  union all
  select 'viewer', module, 'view' from modules
)
insert into public.role_permissions (role_id, permission)
select role.id, module || '.' || action
from role_permissions
join public.roles role on role.key = role_key
on conflict do nothing;

-- Company admin receives every permission, including future module permissions.
insert into public.role_permissions (role_id, permission)
select role.id, permission
from public.roles role
cross join (
  values
    ('wbs_packages.view'), ('wbs_packages.create'), ('wbs_packages.edit'), ('wbs_packages.delete'), ('wbs_packages.approve'),
    ('schedule_activities.view'), ('schedule_activities.create'), ('schedule_activities.edit'), ('schedule_activities.delete'), ('schedule_activities.approve'),
    ('support_requests.view'), ('support_requests.create'), ('support_requests.edit'), ('support_requests.delete'), ('support_requests.approve'),
    ('progress_entries.view'), ('progress_entries.create'), ('progress_entries.edit'), ('progress_entries.delete'), ('progress_entries.approve'),
    ('site_issues.view'), ('site_issues.create'), ('site_issues.edit'), ('site_issues.delete'), ('site_issues.approve'),
    ('inspections.view'), ('inspections.create'), ('inspections.edit'), ('inspections.delete'), ('inspections.approve'),
    ('suppliers.view'), ('suppliers.create'), ('suppliers.edit'), ('suppliers.delete'), ('suppliers.approve'),
    ('purchase_orders.view'), ('purchase_orders.create'), ('purchase_orders.edit'), ('purchase_orders.delete'), ('purchase_orders.approve'),
    ('deliveries.view'), ('deliveries.create'), ('deliveries.edit'), ('deliveries.delete'), ('deliveries.approve'),
    ('crews.view'), ('crews.create'), ('crews.edit'), ('crews.delete'), ('crews.approve'),
    ('attendance.view'), ('attendance.create'), ('attendance.edit'), ('attendance.delete'), ('attendance.approve'),
    ('equipment.view'), ('equipment.create'), ('equipment.edit'), ('equipment.delete'), ('equipment.approve'),
    ('service_records.view'), ('service_records.create'), ('service_records.edit'), ('service_records.delete'), ('service_records.approve'),
    ('cost_items.view'), ('cost_items.create'), ('cost_items.edit'), ('cost_items.delete'), ('cost_items.approve'),
    ('work_orders.view'), ('work_orders.create'), ('work_orders.edit'), ('work_orders.delete'), ('work_orders.approve')
) permissions(permission)
where role.key = 'company_admin'
on conflict do nothing;

alter table public.roles enable row level security;
alter table public.role_permissions enable row level security;
alter table public.user_roles enable row level security;
