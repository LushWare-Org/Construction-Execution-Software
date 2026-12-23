insert into public.role_permissions (role_id, permission)
select grant_row.role_id, 'service_records.' || split_part(grant_row.permission, '.', 2)
from public.role_permissions grant_row
where grant_row.permission in ('equipment.view', 'equipment.create', 'equipment.edit', 'equipment.delete', 'equipment.approve')
on conflict do nothing;

insert into public.company_equipment (asset_tag, name, class, ownership)
select distinct on (trim(asset_tag)) trim(asset_tag), name, category, 'Own'
from public.equipment
order by trim(asset_tag), updated_at desc
on conflict (asset_tag) do nothing;

insert into public.project_resource_assignments (project_id, resource_type, resource_id)
select distinct old.project_id, 'equipment', machine.id
from public.equipment old
join public.company_equipment machine on machine.asset_tag = trim(old.asset_tag)
on conflict (project_id, resource_type, resource_id) do nothing;

do $$
declare
  constraint_name text;
begin
  for constraint_name in
    select con.conname from pg_constraint con
    where con.conrelid = 'public.service_records'::regclass and con.contype = 'f' and con.confrelid = 'public.equipment'::regclass
  loop
    execute format('alter table public.service_records drop constraint %I', constraint_name);
  end loop;
end $$;

update public.service_records record
set equipment_id = machine.id
from public.equipment old
join public.company_equipment machine on machine.asset_tag = trim(old.asset_tag)
where record.equipment_id = old.id;

alter table public.service_records
  add constraint service_records_machine_fkey foreign key (equipment_id) references public.company_equipment (id) on delete restrict;

insert into public.service_records (project_id, equipment_id, service_date, service_type, status, notes, created_by, updated_by)
select old.project_id, machine.id, old.next_service, 'Scheduled service', 'Scheduled', 'Next service (moved from the old machine list)', old.updated_by, old.updated_by
from public.equipment old
join public.company_equipment machine on machine.asset_tag = trim(old.asset_tag)
where old.next_service is not null
  and not exists (
    select 1 from public.service_records existing
    where existing.equipment_id = machine.id and existing.status = 'Scheduled' and existing.service_date = old.next_service
  );

insert into public.equipment_rates (equipment_id, hourly, idle_hourly, effective_from)
select distinct on (machine.id) machine.id, round(old.daily_rate / 8, 4), 0, date '2000-01-01'
from public.equipment old
join public.company_equipment machine on machine.asset_tag = trim(old.asset_tag)
where old.daily_rate is not null
  and not exists (select 1 from public.equipment_rates rate where rate.equipment_id = machine.id)
order by machine.id, old.updated_at desc;
