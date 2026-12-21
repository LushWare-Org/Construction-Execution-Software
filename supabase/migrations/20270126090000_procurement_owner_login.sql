insert into public.role_permissions (role_id, permission)
select r.id, p.permission
from public.roles r
cross join (values ('requisitions.create'), ('requisitions.edit')) as p(permission)
where r.scope = 'project' and r.key = 'procurement'
on conflict do nothing;

insert into public.role_permission_defaults (role_id, permission)
select r.id, p.permission
from public.roles r
cross join (values ('requisitions.create'), ('requisitions.edit')) as p(permission)
where r.scope = 'project' and r.key = 'procurement'
on conflict do nothing;

insert into public.users (email, full_name, role, password_hash)
values ('owner@cems.test', 'Procurement Owner', 'member', '$2b$12$ApaUTGEeRgj/xG2r3CrbcODei.KZLaawttXiHW0.cGA3IsKIYqiNy')
on conflict (email) do nothing;

insert into public.project_memberships (project_id, user_id, role, role_id)
select p.id, u.id, 'contributor', r.id
from public.projects p
cross join public.users u
join public.roles r on r.key = 'procurement' and r.scope = 'project'
where u.email = 'owner@cems.test'
on conflict (project_id, user_id) do nothing;

update public.project_settings s
set procurement_owner_id = u.id
from public.users u
where u.email = 'owner@cems.test'
  and s.procurement_owner_id is null;
