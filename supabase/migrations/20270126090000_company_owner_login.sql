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
values ('owner@cems.test', 'Company Owner', 'admin', '$2b$12$ApaUTGEeRgj/xG2r3CrbcODei.KZLaawttXiHW0.cGA3IsKIYqiNy')
on conflict (email) do nothing;

insert into public.user_roles (user_id, role_id)
select u.id, r.id
from public.users u
join public.roles r on r.key = 'company_admin'
where u.email = 'owner@cems.test'
on conflict do nothing;
