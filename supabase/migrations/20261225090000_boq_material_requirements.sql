create table if not exists public.boq_items (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  wbs_node_id uuid references public.wbs_nodes (id) on delete restrict,
  cost_code_id uuid references public.cost_codes (id) on delete restrict,
  item_no text not null,
  description text not null check (char_length(trim(description)) between 1 and 500),
  qty numeric(18, 3) not null check (qty >= 0),
  unit_id uuid references public.units (id) on delete restrict,
  rate numeric(18, 4) not null check (rate >= 0),
  amount numeric(18, 2) generated always as (qty * rate) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, item_no)
);

create index if not exists boq_items_project_wbs_idx on public.boq_items (project_id, wbs_node_id);
create trigger boq_items_set_updated_at before update on public.boq_items for each row execute function public.set_updated_at();
alter table public.boq_items enable row level security;

create table if not exists public.material_requirements (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  boq_item_id uuid references public.boq_items (id) on delete cascade,
  activity_id uuid references public.schedule_activities (id) on delete cascade,
  material_id uuid references public.materials (id) on delete restrict,
  qty numeric(18, 3) not null check (qty >= 0),
  need_by date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists material_requirements_project_need_idx on public.material_requirements (project_id, need_by);
create trigger material_requirements_set_updated_at before update on public.material_requirements for each row execute function public.set_updated_at();
alter table public.material_requirements enable row level security;

insert into public.role_permissions (role_id, permission)
select role.id, permission.permission
from public.roles role
cross join (
  values
    ('boq.view'), ('boq.create'), ('boq.edit'), ('boq.delete'), ('boq.approve'),
    ('material_requirements.view'), ('material_requirements.create'), ('material_requirements.edit'), ('material_requirements.delete'), ('material_requirements.approve')
) as permission(permission)
where role.key in ('company_admin', 'project_manager', 'planner', 'procurement', 'site_engineer', 'cost_controller')
on conflict do nothing;

insert into public.role_permissions (role_id, permission)
select role.id, permission.permission
from public.roles role
cross join (
  values ('boq.view'), ('material_requirements.view')
) as permission(permission)
where role.key = 'viewer'
on conflict do nothing;
