alter table public.supplier_invoices
  drop constraint if exists supplier_invoices_supplier_invoice_no_check,
  alter column supplier_invoice_no set default '';
alter table public.supplier_invoices
  add constraint supplier_invoices_supplier_invoice_no_check check (char_length(supplier_invoice_no) <= 100);

create table if not exists public.supplier_returns (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  number text,
  purchase_order_id uuid not null references public.purchase_orders (id) on delete restrict,
  store_id uuid not null references public.stores (id) on delete restrict,
  return_date date not null,
  reason text not null check (char_length(trim(reason)) between 1 and 1000),
  remedy text not null check (remedy in ('Replace', 'Credit')),
  status text not null check (status in ('Replacement due', 'Replaced', 'Credit due', 'Credited', 'Closed')),
  credit_expected numeric(18, 2) not null default 0 check (credit_expected >= 0),
  credit_note_no text not null default '' check (char_length(credit_note_no) <= 100),
  credit_note_date date,
  credit_amount numeric(18, 2) check (credit_amount >= 0),
  created_by uuid not null references public.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists supplier_returns_project_idx on public.supplier_returns (project_id, created_at desc);
create index if not exists supplier_returns_po_idx on public.supplier_returns (purchase_order_id);
create trigger supplier_returns_set_updated_at before update on public.supplier_returns for each row execute function public.set_updated_at();
alter table public.supplier_returns enable row level security;
revoke all on table public.supplier_returns from anon, authenticated;

create table if not exists public.supplier_return_lines (
  id uuid primary key default gen_random_uuid(),
  return_id uuid not null references public.supplier_returns (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  purchase_order_line_id uuid not null references public.purchase_order_lines (id) on delete restrict,
  material_id uuid not null references public.materials (id) on delete restrict,
  qty numeric(18, 3) not null check (qty > 0),
  unit_cost numeric(18, 4) not null check (unit_cost >= 0),
  credit_qty numeric(18, 3) not null default 0 check (credit_qty >= 0 and credit_qty <= qty),
  created_at timestamptz not null default now()
);
create index if not exists supplier_return_lines_return_idx on public.supplier_return_lines (return_id);
create index if not exists supplier_return_lines_po_line_idx on public.supplier_return_lines (purchase_order_line_id);
alter table public.supplier_return_lines enable row level security;
revoke all on table public.supplier_return_lines from anon, authenticated;

create or replace view public.purchase_order_line_receipts as
select pol.id as purchase_order_line_id, pol.project_id, pol.qty as ordered,
  coalesce(accepted.qty, 0) as accepted,
  coalesce(returned.qty, 0) as returned,
  coalesce(returned.for_credit, 0) as returned_for_credit,
  coalesce(returned.credited, 0) as credited,
  coalesce(accepted.qty, 0) - coalesce(returned.qty, 0) as kept,
  pol.qty - coalesce(returned.for_credit, 0) as expected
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

with grants(role_key, permission) as (
  values
    ('company_admin', 'supplier_returns.view'), ('company_admin', 'supplier_returns.create'), ('company_admin', 'supplier_returns.edit'),
    ('project_manager', 'supplier_returns.view'), ('project_manager', 'supplier_returns.create'), ('project_manager', 'supplier_returns.edit'),
    ('procurement', 'supplier_returns.view'), ('procurement', 'supplier_returns.create'), ('procurement', 'supplier_returns.edit'),
    ('storekeeper', 'supplier_returns.view'), ('storekeeper', 'supplier_returns.create'),
    ('cost_controller', 'supplier_returns.view'), ('cost_controller', 'supplier_returns.edit')
)
insert into public.role_permissions (role_id, permission)
select role.id, grants.permission from grants join public.roles role on role.key = grants.role_key
on conflict do nothing;

with grants(role_key, permission) as (
  values
    ('project_manager', 'supplier_returns.view'), ('project_manager', 'supplier_returns.create'), ('project_manager', 'supplier_returns.edit'),
    ('procurement', 'supplier_returns.view'), ('procurement', 'supplier_returns.create'), ('procurement', 'supplier_returns.edit'),
    ('storekeeper', 'supplier_returns.view'), ('storekeeper', 'supplier_returns.create'),
    ('cost_controller', 'supplier_returns.view'), ('cost_controller', 'supplier_returns.edit')
)
insert into public.role_permission_defaults (role_id, permission)
select role.id, grants.permission from grants join public.roles role on role.key = grants.role_key and role.scope = 'project'
on conflict do nothing;
