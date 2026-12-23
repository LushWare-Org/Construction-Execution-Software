alter table public.supplier_invoices
  drop constraint if exists supplier_invoices_supplier_invoice_no_check,
  alter column supplier_invoice_no set default '';
alter table public.supplier_invoices
  add constraint supplier_invoices_supplier_invoice_no_check check (char_length(supplier_invoice_no) <= 100);

alter table public.purchase_order_lines
  add column if not exists cancelled_qty numeric(18, 3) not null default 0 check (cancelled_qty >= 0);
alter table public.purchase_orders
  add column if not exists revision integer not null default 0 check (revision >= 0);

create table if not exists public.purchase_order_revisions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  purchase_order_id uuid not null references public.purchase_orders (id) on delete cascade,
  revision integer not null,
  kind text not null check (kind in ('Change', 'Cancel')),
  reason text not null check (char_length(trim(reason)) between 1 and 1000),
  changes jsonb not null default '[]'::jsonb,
  needs_approval boolean not null default false,
  created_by uuid not null references public.users (id),
  created_at timestamptz not null default now()
);
create index if not exists purchase_order_revisions_po_idx on public.purchase_order_revisions (purchase_order_id, revision);
alter table public.purchase_order_revisions enable row level security;
revoke all on table public.purchase_order_revisions from anon, authenticated;

create or replace view public.purchase_order_line_receipts as
select pol.id as purchase_order_line_id, pol.project_id, pol.qty as ordered,
  coalesce(accepted.qty, 0) as accepted,
  coalesce(returned.qty, 0) as returned,
  coalesce(returned.for_credit, 0) as returned_for_credit,
  coalesce(returned.credited, 0) as credited,
  coalesce(accepted.qty, 0) - coalesce(returned.qty, 0) as kept,
  pol.qty - coalesce(returned.for_credit, 0) - pol.cancelled_qty as expected,
  pol.cancelled_qty as cancelled
from public.purchase_order_lines pol
left join (
  select grl.purchase_order_line_id, sum(grl.qty_received - grl.qty_rejected) as qty
  from public.goods_receipt_lines grl
  join public.goods_receipts gr on gr.id = grl.receipt_id and gr.status = 'Posted'
  where grl.purchase_order_line_id is not null
  group by grl.purchase_order_line_id
) accepted on accepted.purchase_order_line_id = pol.id
left join (
  select line.purchase_order_line_id, sum(line.qty) as qty,
    sum(line.qty) filter (where sr.remedy = 'Credit') as for_credit,
    sum(line.credit_qty) filter (where sr.status = 'Credited') as credited
  from public.supplier_return_lines line
  join public.supplier_returns sr on sr.id = line.return_id
  group by line.purchase_order_line_id
) returned on returned.purchase_order_line_id = pol.id;
revoke all on table public.purchase_order_line_receipts from anon, authenticated;
