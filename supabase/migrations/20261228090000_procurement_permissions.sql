insert into public.role_permissions (role_id, permission)
select role.id, permission.permission
from public.roles role
cross join (
  values
    ('requisitions.view'), ('requisitions.create'), ('requisitions.edit'), ('requisitions.delete'), ('requisitions.approve'),
    ('purchase_orders.view'), ('purchase_orders.create'), ('purchase_orders.edit'), ('purchase_orders.delete'), ('purchase_orders.approve'),
    ('goods_receipts.view'), ('goods_receipts.create'), ('goods_receipts.edit'), ('goods_receipts.approve'),
    ('stores.view'), ('stores.create'), ('stores.edit'), ('stores.delete'),
    ('stock.view'), ('stock.edit'),
    ('subcontracts.view'), ('subcontracts.create'), ('subcontracts.edit'), ('subcontracts.approve')
) as permission(permission)
where role.key in ('company_admin', 'project_manager', 'planner', 'procurement', 'site_engineer', 'cost_controller')
on conflict do nothing;

insert into public.role_permissions (role_id, permission)
select role.id, permission.permission
from public.roles role
cross join (
  values
    ('requisitions.view'), ('purchase_orders.view'), ('goods_receipts.view'),
    ('stores.view'), ('stock.view'), ('subcontracts.view')
) as permission(permission)
where role.key = 'viewer'
on conflict do nothing;

create unique index if not exists commitments_line_source_idx
  on public.commitments (source_type, source_id, source_line_id)
  where source_line_id is not null;
