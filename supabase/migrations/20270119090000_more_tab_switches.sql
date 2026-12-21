with switches(permission, base) as (
  values
    ('progress_page.view', 'work_orders.view'),
    ('material_needs_list.view', 'material_requirements.view')
),
granted as (
  insert into public.role_permissions (role_id, permission)
  select rp.role_id, s.permission
  from public.role_permissions rp
  join public.roles r on r.id = rp.role_id and r.scope = 'project'
  join switches s on s.base = rp.permission
  on conflict do nothing
  returning role_id
)
insert into public.role_permission_defaults (role_id, permission)
select d.role_id, s.permission
from public.role_permission_defaults d
join switches s on s.base = d.permission
on conflict do nothing;
