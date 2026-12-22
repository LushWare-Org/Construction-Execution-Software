alter table public.requisition_lines
  add column if not exists company_supplier_id uuid references public.company_suppliers (id) on delete set null;

alter table public.purchase_orders
  add column if not exists emailed_at timestamptz,
  add column if not exists emailed_to text not null default '',
  add column if not exists emailed_revision integer;
