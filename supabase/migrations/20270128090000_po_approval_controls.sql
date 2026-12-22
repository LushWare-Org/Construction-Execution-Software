alter table public.project_settings
  add column if not exists po_approval_limit integer check (po_approval_limit is null or po_approval_limit >= 0);

alter table public.purchase_orders
  add column if not exists approved_by uuid references public.users (id),
  add column if not exists approved_at timestamptz,
  add column if not exists approval_note text not null default '' check (char_length(approval_note) <= 1000);

alter table public.purchase_order_lines
  add column if not exists agreed_rate numeric(18, 4) check (agreed_rate is null or agreed_rate >= 0),
  add column if not exists price_note text not null default '' check (char_length(price_note) <= 500);

update public.purchase_order_lines pol
set agreed_rate = link.rate
from public.purchase_orders po
join public.suppliers supplier on supplier.id = po.supplier_id
join public.company_suppliers company on lower(company.name) = lower(supplier.name)
join public.supplier_materials link on link.supplier_id = company.id
where pol.purchase_order_id = po.id and link.material_id = pol.material_id and pol.agreed_rate is null and link.rate is not null;
