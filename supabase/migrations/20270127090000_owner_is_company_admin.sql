update public.users set role = 'admin', full_name = 'Company Owner' where email = 'owner@cems.test';

insert into public.user_roles (user_id, role_id)
select u.id, r.id
from public.users u
join public.roles r on r.key = 'company_admin'
where u.email = 'owner@cems.test'
on conflict do nothing;

update public.project_settings s
set procurement_owner_id = null
from public.users u
where u.email = 'owner@cems.test' and s.procurement_owner_id = u.id;

delete from public.project_memberships m
using public.users u
where u.email = 'owner@cems.test' and m.user_id = u.id;
