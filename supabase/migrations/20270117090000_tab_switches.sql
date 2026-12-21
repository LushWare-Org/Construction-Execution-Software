with switches(permission, base) as (
  values
    ('work_constraints.view', 'work_orders.view'),
    ('schedule_timeline.view', 'schedule_activities.view'),
    ('schedule_links.view', 'schedule_activities.view'),
    ('cost_budget.view', 'cost_items.view'),
    ('cost_committed.view', 'cost_items.view'),
    ('cost_spent.view', 'cost_items.view'),
    ('workforce_people.view', 'project_assignments.view'),
    ('equipment_plant.view', 'project_assignments.view'),
    ('material_order_plan.view', 'material_requirements.view'),
    ('project_details.view', 'projects.view'),
    ('work_templates.view', 'projects.view'),
    ('job_guide.view', 'projects.view')
),
granted as (
  insert into public.role_permissions (role_id, permission)
  select rp.role_id, s.permission
  from public.role_permissions rp
  join public.roles r on r.id = rp.role_id and r.scope = 'project'
  join switches s on s.base = rp.permission
  on conflict do nothing
  returning role_id, permission
)
insert into public.role_permission_defaults (role_id, permission)
select d.role_id, s.permission
from public.role_permission_defaults d
join switches s on s.base = d.permission
on conflict do nothing;
