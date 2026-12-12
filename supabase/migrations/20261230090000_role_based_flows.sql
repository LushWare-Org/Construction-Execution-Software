insert into public.roles (key, name, scope, system) values
  ('storekeeper', 'Storekeeper', 'project', true)
on conflict (key) do update set name = excluded.name, scope = excluded.scope, system = excluded.system;

delete from public.role_permissions rp
using public.roles role
where rp.role_id = role.id
  and (
    (role.key in ('foreman', 'qa_qc') and rp.permission in ('daily_logs.approve', 'daily_logs.delete', 'timesheets.approve', 'timesheets.delete'))
    or (role.key = 'planner' and rp.permission in ('timesheets.approve', 'timesheets.delete'))
    or (role.key = 'procurement' and rp.permission in (
      'requisitions.create', 'requisitions.edit', 'requisitions.delete', 'requisitions.approve', 'purchase_orders.approve',
      'goods_receipts.create', 'goods_receipts.edit', 'goods_receipts.approve', 'stores.create', 'stores.edit', 'stores.delete', 'stock.edit', 'subcontracts.approve'))
    or (role.key in ('planner', 'site_engineer') and rp.permission in (
      'requisitions.delete', 'requisitions.approve', 'purchase_orders.create', 'purchase_orders.edit', 'purchase_orders.delete', 'purchase_orders.approve',
      'goods_receipts.create', 'goods_receipts.edit', 'goods_receipts.approve', 'stores.create', 'stores.edit', 'stores.delete', 'stock.edit',
      'subcontracts.create', 'subcontracts.edit', 'subcontracts.approve'))
    or (role.key = 'cost_controller' and rp.permission in (
      'requisitions.create', 'requisitions.edit', 'requisitions.delete', 'requisitions.approve', 'purchase_orders.create', 'purchase_orders.edit', 'purchase_orders.delete', 'purchase_orders.approve',
      'goods_receipts.create', 'goods_receipts.edit', 'goods_receipts.approve', 'stores.create', 'stores.edit', 'stores.delete', 'stock.edit',
      'subcontracts.create', 'subcontracts.edit', 'subcontracts.approve'))
  );

insert into public.role_permissions (role_id, permission)
select role.id, grant_row.permission
from (
  values
    ('storekeeper', 'projects.view'), ('storekeeper', 'project_memberships.view'),
    ('storekeeper', 'wbs_nodes.view'), ('storekeeper', 'locations.view'), ('storekeeper', 'project_assignments.view'),
    ('storekeeper', 'work_orders.view'), ('storekeeper', 'daily_logs.view'),
    ('storekeeper', 'boq.view'), ('storekeeper', 'material_requirements.view'),
    ('storekeeper', 'requisitions.view'), ('storekeeper', 'requisitions.create'), ('storekeeper', 'requisitions.edit'),
    ('storekeeper', 'purchase_orders.view'),
    ('storekeeper', 'goods_receipts.view'), ('storekeeper', 'goods_receipts.create'), ('storekeeper', 'goods_receipts.edit'), ('storekeeper', 'goods_receipts.approve'),
    ('storekeeper', 'stores.view'), ('storekeeper', 'stores.create'), ('storekeeper', 'stores.edit'),
    ('storekeeper', 'stock.view'), ('storekeeper', 'stock.edit'),
    ('storekeeper', 'attachments.view'), ('storekeeper', 'attachments.create'), ('storekeeper', 'notifications.view'),
    ('foreman', 'projects.view'), ('foreman', 'project_memberships.view'),
    ('foreman', 'boq.view'), ('foreman', 'material_requirements.view'),
    ('foreman', 'requisitions.view'), ('foreman', 'requisitions.create'), ('foreman', 'requisitions.edit'),
    ('foreman', 'stock.view'), ('foreman', 'stores.view'), ('foreman', 'goods_receipts.view'),
    ('foreman', 'site_issues.view'), ('foreman', 'site_issues.create'), ('foreman', 'site_issues.edit'),
    ('foreman', 'inspections.view'), ('foreman', 'schedule_activities.view'),
    ('qa_qc', 'projects.view'), ('qa_qc', 'project_memberships.view'), ('qa_qc', 'schedule_activities.view'),
    ('site_engineer', 'projects.view'), ('site_engineer', 'project_memberships.view'),
    ('planner', 'projects.view'), ('planner', 'project_memberships.view'),
    ('procurement', 'projects.view'), ('procurement', 'project_memberships.view'),
    ('procurement', 'requisitions.view'), ('procurement', 'daily_logs.view'),
    ('foreman', 'project_assignments.view'), ('foreman', 'work_orders.view'),
    ('cost_controller', 'projects.view'), ('cost_controller', 'project_memberships.view'),
    ('cost_controller', 'daily_logs.view'), ('cost_controller', 'timesheets.view'),
    ('cost_controller', 'labour_rates.view'), ('cost_controller', 'equipment_rates.view'),
    ('project_manager', 'labour_rates.view'), ('project_manager', 'equipment_rates.view'),
    ('company_admin', 'labour_rates.view'), ('company_admin', 'labour_rates.create'), ('company_admin', 'labour_rates.edit'), ('company_admin', 'labour_rates.delete'),
    ('company_admin', 'equipment_rates.view'), ('company_admin', 'equipment_rates.create'), ('company_admin', 'equipment_rates.edit'), ('company_admin', 'equipment_rates.delete')
) as grant_row(role_key, permission)
join public.roles role on role.key = grant_row.role_key
on conflict do nothing;

create table if not exists public.schedule_dependencies (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  predecessor_id uuid not null references public.schedule_activities (id) on delete cascade,
  successor_id uuid not null references public.schedule_activities (id) on delete cascade,
  lag_days integer not null default 0 check (lag_days between -365 and 365),
  created_at timestamptz not null default now(),
  check (predecessor_id <> successor_id),
  unique (predecessor_id, successor_id)
);
create index if not exists schedule_dependencies_project_idx on public.schedule_dependencies (project_id);
alter table public.schedule_dependencies enable row level security;
