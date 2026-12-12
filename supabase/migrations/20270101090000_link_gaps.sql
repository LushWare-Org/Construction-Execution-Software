alter table public.subcontracts
  add column if not exists cost_code_id uuid references public.cost_codes (id) on delete restrict,
  add column if not exists wbs_node_id uuid references public.wbs_nodes (id) on delete restrict;

alter table public.schedule_activities
  add column if not exists wbs_node_id uuid references public.wbs_nodes (id) on delete restrict;

update public.schedule_activities activity
set wbs_node_id = node.id
from public.wbs_packages package
join public.wbs_nodes node on node.project_id = package.project_id and lower(node.code) = lower(package.code)
where activity.wbs_package_id = package.id and activity.wbs_node_id is null;

create or replace function public.post_service_record_cost()
returns trigger
language plpgsql
as $$
declare
  equipment_code uuid;
begin
  if tg_op = 'UPDATE' and old.status is not distinct from new.status and old.cost is not distinct from new.cost
    and old.service_date is not distinct from new.service_date then
    return new;
  end if;
  if tg_op in ('UPDATE', 'DELETE') then
    insert into public.cost_transactions (project_id, wbs_node_id, cost_code_id, category, txn_date, qty, unit_id, rate, amount, source_type, source_id, source_line_id, reversal_of)
    select project_id, wbs_node_id, cost_code_id, category, txn_date, qty, unit_id, rate, -amount, source_type, source_id, source_line_id, id
    from public.cost_transactions posted
    where posted.source_type = 'service_record' and posted.source_id = old.id and posted.reversal_of is null
      and not exists (select 1 from public.cost_transactions reversal where reversal.reversal_of = posted.id);
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  if new.status = 'Completed' and coalesce(new.cost, 0) > 0 then
    select id into equipment_code from public.cost_codes where default_category = 'Equipment' order by code limit 1;
    insert into public.cost_transactions (project_id, cost_code_id, category, txn_date, qty, rate, amount, source_type, source_id, source_line_id)
    values (new.project_id, equipment_code, 'Equipment', new.service_date, 1, new.cost, new.cost, 'service_record', new.id, gen_random_uuid());
  end if;
  return new;
end;
$$;

drop trigger if exists service_records_post_cost on public.service_records;
create trigger service_records_post_cost
  after insert or update or delete on public.service_records
  for each row execute function public.post_service_record_cost();

insert into public.cost_transactions (project_id, cost_code_id, category, txn_date, qty, rate, amount, source_type, source_id, source_line_id)
select record.project_id,
  (select id from public.cost_codes where default_category = 'Equipment' order by code limit 1),
  'Equipment', record.service_date, 1, record.cost, record.cost, 'service_record', record.id, gen_random_uuid()
from public.service_records record
where record.status = 'Completed' and coalesce(record.cost, 0) > 0
  and not exists (select 1 from public.cost_transactions posted where posted.source_type = 'service_record' and posted.source_id = record.id);

create or replace function public.block_work_order_for_constraint(target uuid)
returns void
language sql
as $$
  update public.work_orders set status = 'blocked', updated_at = now()
  where id = target and status in ('ready', 'in_progress');
$$;

create or replace function public.work_order_constraint_blocks()
returns trigger
language plpgsql
as $$
begin
  if new.status = 'Open' and new.work_order_id is not null
    and (tg_op = 'INSERT' or old.status is distinct from 'Open') then
    perform public.block_work_order_for_constraint(new.work_order_id);
  end if;
  return new;
end;
$$;

drop trigger if exists work_order_constraints_block on public.work_order_constraints;
create trigger work_order_constraints_block
  after insert or update of status on public.work_order_constraints
  for each row execute function public.work_order_constraint_blocks();

create or replace function public.sync_constraints_from_source()
returns trigger
language plpgsql
as $$
declare
  still_open boolean;
begin
  if tg_table_name = 'inspections' then
    still_open := new.status <> 'Passed';
  else
    still_open := new.status in ('Open', 'Response due');
  end if;
  if old.status is not distinct from new.status then
    return new;
  end if;
  update public.work_order_constraints
  set status = case when still_open then 'Open' else 'Cleared' end
  where source_entity = tg_table_name and source_id = new.id
    and status is distinct from case when still_open then 'Open' else 'Cleared' end;
  return new;
end;
$$;

drop trigger if exists inspections_sync_constraints on public.inspections;
create trigger inspections_sync_constraints
  after update of status on public.inspections
  for each row execute function public.sync_constraints_from_source();

drop trigger if exists site_issues_sync_constraints on public.site_issues;
create trigger site_issues_sync_constraints
  after update of status on public.site_issues
  for each row execute function public.sync_constraints_from_source();
