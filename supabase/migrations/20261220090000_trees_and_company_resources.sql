create extension if not exists ltree;

create or replace function public.current_user_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid()
$$;

create or replace function public.has_company_permission(permission_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles user_role
    join public.role_permissions role_permission on role_permission.role_id = user_role.role_id
    where user_role.user_id = auth.uid()
      and role_permission.permission = permission_key
  )
$$;

create or replace function public.has_project_permission(project_uuid uuid, permission_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.project_memberships membership
    join public.role_permissions role_permission on role_permission.role_id = membership.role_id
    where membership.project_id = project_uuid
      and membership.user_id = auth.uid()
      and role_permission.permission = permission_key
  )
$$;

create table if not exists public.units (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Za-z0-9_.-]+$'),
  name text not null check (char_length(trim(name)) between 1 and 200),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.cost_codes (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid references public.cost_codes (id) on delete restrict,
  code text not null unique check (code ~ '^[A-Za-z0-9_-]+$'),
  name text not null check (char_length(trim(name)) between 1 and 200),
  default_category text,
  path ltree not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (parent_id is null or parent_id <> id)
);

create table if not exists public.phases (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 200),
  sort integer not null default 0,
  start_date date,
  finish_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, name),
  check (start_date is null or finish_date is null or finish_date >= start_date)
);

create table if not exists public.locations (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  parent_id uuid,
  code text not null check (code ~ '^[A-Za-z0-9_-]+$'),
  name text not null check (char_length(trim(name)) between 1 and 200),
  type text not null check (type in ('site', 'building', 'level', 'zone')),
  path ltree not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, code),
  unique (project_id, id),
  foreign key (project_id, parent_id) references public.locations (project_id, id) on delete restrict,
  check (parent_id is null or parent_id <> id)
);

create table if not exists public.wbs_nodes (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  parent_id uuid,
  location_id uuid,
  responsible_user_id uuid references public.users (id) on delete set null,
  code text not null check (code ~ '^[A-Za-z0-9_-]+$'),
  name text not null check (char_length(trim(name)) between 1 and 200),
  type text not null check (type in ('phase', 'area', 'package')),
  path ltree not null,
  planned_start date,
  planned_finish date,
  status text not null default 'Not started' check (status in ('Not started', 'In progress', 'Complete', 'On hold')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, code),
  unique (project_id, id),
  foreign key (project_id, parent_id) references public.wbs_nodes (project_id, id) on delete restrict,
  foreign key (project_id, location_id) references public.locations (project_id, id) on delete restrict,
  check (parent_id is null or parent_id <> id),
  check (planned_start is null or planned_finish is null or planned_finish >= planned_start)
);

create table if not exists public.trades (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Za-z0-9_-]+$'),
  name text not null check (char_length(trim(name)) between 1 and 200),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.company_workers (
  id uuid primary key default gen_random_uuid(),
  employee_no text not null unique check (char_length(trim(employee_no)) between 1 and 100),
  name text not null check (char_length(trim(name)) between 1 and 200),
  trade_id uuid references public.trades (id) on delete restrict,
  employment_type text not null check (employment_type in ('Employee', 'Contractor', 'Casual')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.worker_certifications (
  id uuid primary key default gen_random_uuid(),
  worker_id uuid not null references public.company_workers (id) on delete cascade,
  type text not null check (char_length(trim(type)) between 1 and 200),
  number text not null check (char_length(trim(number)) between 1 and 200),
  expires_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (worker_id, type, number)
);

create table if not exists public.company_crews (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Za-z0-9_-]+$'),
  name text not null check (char_length(trim(name)) between 1 and 200),
  trade_id uuid references public.trades (id) on delete restrict,
  supervisor_user_id uuid references public.users (id) on delete set null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.crew_members (
  crew_id uuid not null references public.company_crews (id) on delete cascade,
  worker_id uuid not null references public.company_workers (id) on delete cascade,
  role text not null default 'Member',
  primary key (crew_id, worker_id)
);

create table if not exists public.company_equipment (
  id uuid primary key default gen_random_uuid(),
  asset_tag text not null unique check (char_length(trim(asset_tag)) between 1 and 100),
  name text not null check (char_length(trim(name)) between 1 and 200),
  class text not null check (char_length(trim(class)) between 1 and 100),
  ownership text not null check (ownership in ('Own', 'Rented', 'Leased')),
  supplier_id uuid,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.company_suppliers (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Za-z0-9_-]+$'),
  name text not null check (char_length(trim(name)) between 1 and 200),
  category text not null check (char_length(trim(category)) between 1 and 100),
  contact_name text,
  phone text,
  email text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.company_equipment
  add constraint company_equipment_supplier_fk foreign key (supplier_id) references public.company_suppliers (id) on delete restrict;

create table if not exists public.subcontractors (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Za-z0-9_-]+$'),
  name text not null check (char_length(trim(name)) between 1 and 200),
  trade_id uuid references public.trades (id) on delete restrict,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.materials (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Za-z0-9_-]+$'),
  name text not null check (char_length(trim(name)) between 1 and 200),
  unit_id uuid references public.units (id) on delete restrict,
  stocked boolean not null default false,
  category text not null check (char_length(trim(category)) between 1 and 100),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.project_resource_assignments (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  resource_type text not null check (resource_type in ('worker', 'crew', 'equipment', 'supplier', 'subcontractor', 'material')),
  resource_id uuid not null,
  from_date date,
  to_date date,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, resource_type, resource_id),
  check (from_date is null or to_date is null or to_date >= from_date)
);

create or replace function public.set_tree_path()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  parent_path public.ltree;
begin
  if new.parent_id is null then
    new.path = new.code::public.ltree;
  else
    select path into parent_path from public.cost_codes where id = new.parent_id;
    if parent_path is null then raise exception 'Parent cost code not found'; end if;
    new.path = parent_path || new.code::public.ltree;
  end if;
  return new;
end;
$$;

create or replace function public.set_project_tree_path()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  parent_path public.ltree;
begin
  if new.parent_id is null then
    new.path = new.code::public.ltree;
  else
    execute format('select path from public.%I where id = $1 and project_id = $2', TG_TABLE_NAME)
      into parent_path using new.parent_id, new.project_id;
    if parent_path is null then raise exception 'Parent tree node not found'; end if;
    new.path = parent_path || new.code::public.ltree;
  end if;
  return new;
end;
$$;

create or replace function public.refresh_descendant_paths()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.path is distinct from new.path then
    execute format(
      'update public.%I set path = $1 || subpath(path, nlevel($2::public.ltree)) where project_id = $2 and path <@ $3 and id <> $4', TG_TABLE_NAME
    ) using new.path, new.project_id, old.path, new.id;
  end if;
  return new;
end;
$$;

create trigger cost_codes_set_path before insert or update of parent_id, code on public.cost_codes
  for each row execute function public.set_tree_path();

create trigger locations_set_path before insert or update of parent_id, code on public.locations
  for each row execute function public.set_project_tree_path();
create trigger locations_refresh_paths after update of path on public.locations
  for each row execute function public.refresh_descendant_paths();

create trigger wbs_nodes_set_path before insert or update of parent_id, code on public.wbs_nodes
  for each row execute function public.set_project_tree_path();
create trigger wbs_nodes_refresh_paths after update of path on public.wbs_nodes
  for each row execute function public.refresh_descendant_paths();

insert into public.units (code, name)
values ('m', 'Metre'), ('m2', 'Square metre'), ('m3', 'Cubic metre'), ('kg', 'Kilogram'), ('t', 'Tonne'), ('hr', 'Hour'), ('day', 'Day'), ('nr', 'Number')
on conflict (code) do nothing;

insert into public.trades (code, name)
values
  ('general_labour', 'General labour'), ('carpenter', 'Carpenter'), ('mason', 'Mason'),
  ('steel_fixer', 'Steel fixer'), ('electrician', 'Electrician'), ('plumber', 'Plumber'),
  ('plant_operator', 'Plant operator'), ('supervisor', 'Supervisor')
on conflict (code) do nothing;

insert into public.role_permissions (role_id, permission)
select role.id, permission
from public.roles role
cross join (
  values
    ('company_resources.view'), ('company_resources.create'), ('company_resources.edit'), ('company_resources.delete'), ('company_resources.admin'),
    ('project_assignments.view'), ('project_assignments.create'), ('project_assignments.edit'), ('project_assignments.delete'), ('project_assignments.admin'),
    ('wbs_nodes.view'), ('wbs_nodes.create'), ('wbs_nodes.edit'), ('wbs_nodes.delete'), ('wbs_nodes.admin'),
    ('locations.view'), ('locations.create'), ('locations.edit'), ('locations.delete'), ('locations.admin'),
    ('cost_codes.view'), ('cost_codes.create'), ('cost_codes.edit'), ('cost_codes.delete'), ('cost_codes.admin')
) permissions(permission)
where role.key = 'company_admin'
on conflict do nothing;

with role_permissions(role_key, permission) as (
  values
    ('project_manager', 'wbs_nodes.view'), ('project_manager', 'wbs_nodes.create'), ('project_manager', 'wbs_nodes.edit'), ('project_manager', 'wbs_nodes.delete'), ('project_manager', 'wbs_nodes.admin'),
    ('project_manager', 'locations.view'), ('project_manager', 'locations.create'), ('project_manager', 'locations.edit'), ('project_manager', 'locations.delete'), ('project_manager', 'locations.admin'),
    ('project_manager', 'project_assignments.view'), ('project_manager', 'project_assignments.create'), ('project_manager', 'project_assignments.edit'), ('project_manager', 'project_assignments.delete'), ('project_manager', 'project_assignments.admin'),
    ('planner', 'wbs_nodes.view'), ('planner', 'wbs_nodes.create'), ('planner', 'wbs_nodes.edit'), ('planner', 'locations.view'), ('planner', 'locations.create'), ('planner', 'locations.edit'),
    ('planner', 'project_assignments.view'), ('planner', 'project_assignments.create'), ('planner', 'project_assignments.edit'),
    ('site_engineer', 'wbs_nodes.view'), ('site_engineer', 'locations.view'), ('site_engineer', 'project_assignments.view'),
    ('foreman', 'wbs_nodes.view'), ('foreman', 'locations.view'), ('foreman', 'project_assignments.view'),
    ('qa_qc', 'wbs_nodes.view'), ('qa_qc', 'locations.view'), ('qa_qc', 'project_assignments.view'),
    ('procurement', 'wbs_nodes.view'), ('procurement', 'locations.view'), ('procurement', 'project_assignments.view'), ('procurement', 'project_assignments.create'), ('procurement', 'project_assignments.edit'),
    ('cost_controller', 'wbs_nodes.view'), ('cost_controller', 'locations.view'), ('cost_controller', 'project_assignments.view'),
    ('viewer', 'wbs_nodes.view'), ('viewer', 'locations.view'), ('viewer', 'project_assignments.view')
)
insert into public.role_permissions (role_id, permission)
select role.id, permission
from role_permissions
join public.roles role on role.key = role_key
on conflict do nothing;

create index if not exists cost_codes_path_idx on public.cost_codes using gist (path);
create index if not exists locations_project_path_idx on public.locations using gist (path);
create index if not exists wbs_nodes_project_path_idx on public.wbs_nodes using gist (path);
create index if not exists project_resource_assignments_project_idx on public.project_resource_assignments (project_id, resource_type, active);

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'units', 'cost_codes', 'phases', 'locations', 'wbs_nodes', 'trades', 'company_workers',
    'worker_certifications', 'company_crews', 'company_equipment', 'company_suppliers',
    'subcontractors', 'materials', 'project_resource_assignments'
  ] loop
    execute format(
      'create trigger %1$s_set_updated_at before update on public.%1$s for each row execute function public.set_updated_at()',
      table_name
    );
  end loop;
end $$;

alter table public.units enable row level security;
alter table public.cost_codes enable row level security;
alter table public.phases enable row level security;
alter table public.locations enable row level security;
alter table public.wbs_nodes enable row level security;
alter table public.trades enable row level security;
alter table public.company_workers enable row level security;
alter table public.worker_certifications enable row level security;
alter table public.company_crews enable row level security;
alter table public.crew_members enable row level security;
alter table public.company_equipment enable row level security;
alter table public.company_suppliers enable row level security;
alter table public.subcontractors enable row level security;
alter table public.materials enable row level security;
alter table public.project_resource_assignments enable row level security;

create policy units_company_read on public.units for select using (public.current_user_id() is not null);
create policy units_company_admin on public.units for all using (public.has_company_permission('company_resources.admin')) with check (public.has_company_permission('company_resources.admin'));
create policy cost_codes_company_read on public.cost_codes for select using (public.current_user_id() is not null);
create policy cost_codes_company_admin on public.cost_codes for all using (public.has_company_permission('company_resources.admin')) with check (public.has_company_permission('company_resources.admin'));
create policy trades_company_read on public.trades for select using (public.current_user_id() is not null);
create policy trades_company_admin on public.trades for all using (public.has_company_permission('company_resources.admin')) with check (public.has_company_permission('company_resources.admin'));
create policy company_workers_company_read on public.company_workers for select using (public.current_user_id() is not null);
create policy company_workers_company_admin on public.company_workers for all using (public.has_company_permission('company_resources.admin')) with check (public.has_company_permission('company_resources.admin'));
create policy worker_certifications_company_read on public.worker_certifications for select using (public.current_user_id() is not null);
create policy worker_certifications_company_admin on public.worker_certifications for all using (public.has_company_permission('company_resources.admin')) with check (public.has_company_permission('company_resources.admin'));
create policy company_crews_company_read on public.company_crews for select using (public.current_user_id() is not null);
create policy company_crews_company_admin on public.company_crews for all using (public.has_company_permission('company_resources.admin')) with check (public.has_company_permission('company_resources.admin'));
create policy crew_members_company_read on public.crew_members for select using (public.current_user_id() is not null);
create policy crew_members_company_admin on public.crew_members for all using (public.has_company_permission('company_resources.admin')) with check (public.has_company_permission('company_resources.admin'));
create policy company_equipment_company_read on public.company_equipment for select using (public.current_user_id() is not null);
create policy company_equipment_company_admin on public.company_equipment for all using (public.has_company_permission('company_resources.admin')) with check (public.has_company_permission('company_resources.admin'));
create policy company_suppliers_company_read on public.company_suppliers for select using (public.current_user_id() is not null);
create policy company_suppliers_company_admin on public.company_suppliers for all using (public.has_company_permission('company_resources.admin')) with check (public.has_company_permission('company_resources.admin'));
create policy subcontractors_company_read on public.subcontractors for select using (public.current_user_id() is not null);
create policy subcontractors_company_admin on public.subcontractors for all using (public.has_company_permission('company_resources.admin')) with check (public.has_company_permission('company_resources.admin'));
create policy materials_company_read on public.materials for select using (public.current_user_id() is not null);
create policy materials_company_admin on public.materials for all using (public.has_company_permission('company_resources.admin')) with check (public.has_company_permission('company_resources.admin'));

create policy phases_project_read on public.phases for select using (public.has_project_permission(project_id, 'projects.view'));
create policy phases_project_admin on public.phases for all using (public.has_project_permission(project_id, 'projects.edit')) with check (public.has_project_permission(project_id, 'projects.edit'));
create policy locations_project_read on public.locations for select using (public.has_project_permission(project_id, 'locations.view'));
create policy locations_project_admin on public.locations for all using (public.has_project_permission(project_id, 'locations.edit')) with check (public.has_project_permission(project_id, 'locations.edit'));
create policy wbs_nodes_project_read on public.wbs_nodes for select using (public.has_project_permission(project_id, 'wbs_nodes.view'));
create policy wbs_nodes_project_admin on public.wbs_nodes for all using (public.has_project_permission(project_id, 'wbs_nodes.edit')) with check (public.has_project_permission(project_id, 'wbs_nodes.edit'));
create policy project_resource_assignments_project_read on public.project_resource_assignments for select using (public.has_project_permission(project_id, 'project_assignments.view'));
create policy project_resource_assignments_project_admin on public.project_resource_assignments for all using (public.has_project_permission(project_id, 'project_assignments.edit')) with check (public.has_project_permission(project_id, 'project_assignments.edit'));
