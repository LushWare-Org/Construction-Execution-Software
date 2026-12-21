insert into public.users (email, full_name, role, password_hash)
values ('cost.controller@cems.test', 'Cost Controller', 'member', '$2b$12$hLxIqk/VaeCW1dtk9J3v1u9Pw.lGwwVSPAZ9hcWRGtWRFiN/doBcG')
on conflict (email) do nothing;

insert into public.project_memberships (project_id, user_id, role, role_id)
select p.id, u.id, 'contributor', r.id
from public.projects p
cross join public.users u
join public.roles r on r.key = 'cost_controller' and r.scope = 'project'
where u.email = 'cost.controller@cems.test'
on conflict (project_id, user_id) do nothing;
