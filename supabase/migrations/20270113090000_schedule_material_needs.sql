alter table public.material_requirements add column if not exists from_schedule boolean not null default false;

create unique index if not exists material_requirements_schedule_unique
  on public.material_requirements (activity_id, material_id) where from_schedule;

insert into public.material_requirements (project_id, activity_id, material_id, qty, from_schedule)
select resource.project_id, resource.activity_id, resource.resource_id, sum(resource.quantity), true
from public.activity_resources resource
where resource.resource_type = 'material' and resource.resource_id is not null
  and not exists (
    select 1 from public.material_requirements existing
    where existing.activity_id = resource.activity_id and existing.material_id = resource.resource_id
  )
group by resource.project_id, resource.activity_id, resource.resource_id
on conflict do nothing;
