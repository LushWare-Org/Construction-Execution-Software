create table if not exists public.legacy_stock_mismatch_reports (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  purchase_order_id uuid references public.purchase_orders (id) on delete cascade,
  delivery_id uuid references public.deliveries (id) on delete cascade,
  material_text text not null,
  reason text not null,
  created_at timestamptz not null default now(),
  unique (project_id, delivery_id)
);

alter table public.legacy_stock_mismatch_reports enable row level security;

insert into public.stores (project_id, code, name, active)
select id, 'MAIN', 'Main store', true
from public.projects
on conflict (project_id, code) do nothing;

with accepted_deliveries as (
  select
    delivery.id as delivery_id,
    delivery.project_id,
    delivery.purchase_order_id,
    delivery.quantity_received,
    po.material,
    po.order_value,
    po.quantity,
    delivery.delivered_date
  from public.deliveries delivery
  join public.purchase_orders po
    on po.id = delivery.purchase_order_id
   and po.project_id = delivery.project_id
  where delivery.status in ('Accepted', 'Partial')
), matched as (
  select
    accepted.*,
    material.id as material_id,
    store.id as store_id,
    case
      when accepted.order_value is not null and accepted.quantity > 0
        then accepted.order_value / accepted.quantity
      else 0
    end as unit_cost
  from accepted_deliveries accepted
  left join lateral (
    select id
    from public.materials
    where lower(trim(code)) = lower(trim(accepted.material))
       or lower(trim(name)) = lower(trim(accepted.material))
    order by
      case when lower(trim(code)) = lower(trim(accepted.material)) then 0 else 1 end,
      code
    limit 1
  ) material on true
  left join public.stores store
    on store.project_id = accepted.project_id
   and store.code = 'MAIN'
)
insert into public.legacy_stock_mismatch_reports (
  project_id,
  purchase_order_id,
  delivery_id,
  material_text,
  reason
)
select project_id, purchase_order_id, delivery_id, material,
  case
    when store_id is null then 'Main store is missing'
    else 'No material matched by code or name'
  end
from matched
where material_id is null or store_id is null
on conflict (project_id, delivery_id) do nothing;

with accepted_deliveries as (
  select
    delivery.id as delivery_id,
    delivery.project_id,
    po.material,
    po.order_value,
    po.quantity,
    delivery.quantity_received,
    delivery.delivered_date
  from public.deliveries delivery
  join public.purchase_orders po
    on po.id = delivery.purchase_order_id
   and po.project_id = delivery.project_id
  where delivery.status in ('Accepted', 'Partial')
), matched as (
  select
    accepted.*,
    material.id as material_id,
    store.id as store_id,
    case
      when accepted.order_value is not null and accepted.quantity > 0
        then accepted.order_value / accepted.quantity
      else 0
    end as unit_cost
  from accepted_deliveries accepted
  join lateral (
    select id
    from public.materials
    where lower(trim(code)) = lower(trim(accepted.material))
       or lower(trim(name)) = lower(trim(accepted.material))
    order by
      case when lower(trim(code)) = lower(trim(accepted.material)) then 0 else 1 end,
      code
    limit 1
  ) material on true
  join public.stores store
    on store.project_id = accepted.project_id
   and store.code = 'MAIN'
)
insert into public.stock_transactions (
  project_id,
  store_id,
  material_id,
  type,
  qty,
  unit_cost,
  source_type,
  source_id,
  source_line_id,
  txn_date
)
select
  project_id,
  store_id,
  material_id,
  'receipt',
  quantity_received,
  unit_cost,
  'legacy_delivery',
  delivery_id,
  delivery_id,
  delivered_date
from matched
on conflict (source_type, source_id, source_line_id) do nothing;
