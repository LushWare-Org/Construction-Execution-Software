create or replace view public.stock_balances as
with quantities as (
  select project_id, store_id, material_id, sum(qty) as qty
  from public.stock_transactions
  group by project_id, store_id, material_id
), receipt_costs as (
  select project_id, store_id, material_id,
    case when sum(qty) > 0 then sum(qty * unit_cost) / sum(qty) else 0 end as weighted_average_cost
  from public.stock_transactions
  where type = 'receipt' and qty > 0
  group by project_id, store_id, material_id
)
select quantities.project_id,
  quantities.store_id,
  quantities.material_id,
  quantities.qty,
  coalesce(receipt_costs.weighted_average_cost, 0) as weighted_average_cost
from quantities
left join receipt_costs
  on receipt_costs.project_id = quantities.project_id
 and receipt_costs.store_id = quantities.store_id
 and receipt_costs.material_id = quantities.material_id;
