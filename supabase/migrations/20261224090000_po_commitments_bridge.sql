create unique index if not exists commitments_source_no_line_idx
  on public.commitments (source_type, source_id)
  where source_line_id is null;

insert into public.commitments (
  project_id,
  wbs_node_id,
  cost_code_id,
  source_type,
  source_id,
  source_line_id,
  amount,
  remaining
)
select
  po.project_id,
  null,
  null,
  'purchase_order',
  po.id,
  null,
  coalesce(po.order_value, 0),
  case
    when po.status in ('Ordered', 'In transit') then coalesce(po.order_value, 0)
    else 0
  end
from public.purchase_orders po
where po.status <> 'Cancelled'
  and coalesce(po.order_value, 0) >= 0
on conflict (source_type, source_id)
  where source_line_id is null
  do update set
    amount = excluded.amount,
    remaining = excluded.remaining,
    updated_at = now();

create index if not exists commitments_project_remaining_idx
  on public.commitments (project_id, remaining desc);
