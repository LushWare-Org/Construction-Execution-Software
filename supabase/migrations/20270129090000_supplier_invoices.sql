create table if not exists public.supplier_invoices (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  number text,
  purchase_order_id uuid not null references public.purchase_orders (id) on delete restrict,
  supplier_invoice_no text not null check (char_length(trim(supplier_invoice_no)) between 1 and 100),
  invoice_date date not null,
  due_date date,
  tax_amount numeric(18, 2) not null default 0 check (tax_amount >= 0),
  status text not null default 'On hold' check (status in ('Matched', 'On hold', 'Approved', 'Paid', 'Rejected')),
  note text not null default '' check (char_length(note) <= 1000),
  approved_by uuid references public.users (id),
  approved_at timestamptz,
  paid_on date,
  payment_ref text not null default '' check (char_length(payment_ref) <= 200),
  created_by uuid not null references public.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (due_date is null or due_date >= invoice_date)
);
create index if not exists supplier_invoices_project_idx on public.supplier_invoices (project_id, created_at desc);
create index if not exists supplier_invoices_po_idx on public.supplier_invoices (purchase_order_id);
create trigger supplier_invoices_set_updated_at before update on public.supplier_invoices for each row execute function public.set_updated_at();
alter table public.supplier_invoices enable row level security;
revoke all on table public.supplier_invoices from anon, authenticated;

create table if not exists public.supplier_invoice_lines (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.supplier_invoices (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  purchase_order_line_id uuid not null references public.purchase_order_lines (id) on delete restrict,
  qty numeric(18, 3) not null check (qty > 0),
  rate numeric(18, 4) not null check (rate >= 0),
  amount numeric(18, 2) generated always as (qty * rate) stored,
  problems text not null default '' check (char_length(problems) <= 1000),
  created_at timestamptz not null default now()
);
create index if not exists supplier_invoice_lines_invoice_idx on public.supplier_invoice_lines (invoice_id);
create index if not exists supplier_invoice_lines_po_line_idx on public.supplier_invoice_lines (purchase_order_line_id);
alter table public.supplier_invoice_lines enable row level security;
revoke all on table public.supplier_invoice_lines from anon, authenticated;

with grants(role_key, permission) as (
  values
    ('company_admin', 'supplier_invoices.view'), ('company_admin', 'supplier_invoices.create'), ('company_admin', 'supplier_invoices.edit'), ('company_admin', 'supplier_invoices.approve'),
    ('project_manager', 'supplier_invoices.view'), ('project_manager', 'supplier_invoices.create'), ('project_manager', 'supplier_invoices.edit'), ('project_manager', 'supplier_invoices.approve'),
    ('cost_controller', 'supplier_invoices.view'), ('cost_controller', 'supplier_invoices.create'), ('cost_controller', 'supplier_invoices.edit'), ('cost_controller', 'supplier_invoices.approve'),
    ('procurement', 'supplier_invoices.view'), ('procurement', 'supplier_invoices.create'), ('procurement', 'supplier_invoices.edit')
)
insert into public.role_permissions (role_id, permission)
select role.id, grants.permission from grants join public.roles role on role.key = grants.role_key
on conflict do nothing;

with grants(role_key, permission) as (
  values
    ('project_manager', 'supplier_invoices.view'), ('project_manager', 'supplier_invoices.create'), ('project_manager', 'supplier_invoices.edit'), ('project_manager', 'supplier_invoices.approve'),
    ('cost_controller', 'supplier_invoices.view'), ('cost_controller', 'supplier_invoices.create'), ('cost_controller', 'supplier_invoices.edit'), ('cost_controller', 'supplier_invoices.approve'),
    ('procurement', 'supplier_invoices.view'), ('procurement', 'supplier_invoices.create'), ('procurement', 'supplier_invoices.edit')
)
insert into public.role_permission_defaults (role_id, permission)
select role.id, grants.permission from grants join public.roles role on role.key = grants.role_key and role.scope = 'project'
on conflict do nothing;
