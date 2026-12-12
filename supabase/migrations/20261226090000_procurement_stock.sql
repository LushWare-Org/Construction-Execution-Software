create table if not exists public.requisitions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  number text,
  status text not null default 'Draft' check (status in ('Draft', 'Submitted', 'Approved', 'Rejected', 'Converted')),
  need_by date,
  requested_by uuid references public.users (id),
  submitted_at timestamptz,
  approved_at timestamptz,
  approved_by uuid references public.users (id),
  rejected_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, number)
);
create trigger requisitions_set_updated_at before update on public.requisitions for each row execute function public.set_updated_at();
alter table public.requisitions enable row level security;

create table if not exists public.requisition_lines (
  id uuid primary key default gen_random_uuid(),
  requisition_id uuid not null references public.requisitions (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  boq_item_id uuid references public.boq_items (id) on delete restrict,
  material_id uuid references public.materials (id) on delete restrict,
  qty numeric(18, 3) not null check (qty >= 0),
  unit_id uuid references public.units (id) on delete restrict,
  need_by date,
  created_at timestamptz not null default now()
);
alter table public.requisition_lines enable row level security;

create table if not exists public.purchase_order_lines (
  id uuid primary key default gen_random_uuid(),
  purchase_order_id uuid not null references public.purchase_orders (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  requisition_line_id uuid references public.requisition_lines (id) on delete restrict,
  material_id uuid references public.materials (id) on delete restrict,
  description text not null default '',
  qty numeric(18, 3) not null check (qty >= 0),
  unit_id uuid references public.units (id) on delete restrict,
  rate numeric(18, 4) not null check (rate >= 0),
  amount numeric(18, 2) generated always as (qty * rate) stored,
  wbs_node_id uuid references public.wbs_nodes (id) on delete restrict,
  cost_code_id uuid references public.cost_codes (id) on delete restrict,
  created_at timestamptz not null default now()
);
create index if not exists purchase_order_lines_po_idx on public.purchase_order_lines (purchase_order_id);
alter table public.purchase_order_lines enable row level security;

create table if not exists public.goods_receipts (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  purchase_order_id uuid references public.purchase_orders (id) on delete restrict,
  store_id uuid,
  receipt_date date not null,
  delivery_note text,
  status text not null default 'Draft' check (status in ('Draft', 'Posted', 'Rejected')),
  posted_at timestamptz,
  posted_by uuid references public.users (id),
  created_by uuid not null references public.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger goods_receipts_set_updated_at before update on public.goods_receipts for each row execute function public.set_updated_at();
alter table public.goods_receipts enable row level security;

create table if not exists public.goods_receipt_lines (
  id uuid primary key default gen_random_uuid(),
  receipt_id uuid not null references public.goods_receipts (id) on delete cascade,
  purchase_order_line_id uuid references public.purchase_order_lines (id) on delete restrict,
  material_id uuid references public.materials (id) on delete restrict,
  store_id uuid,
  qty_received numeric(18, 3) not null check (qty_received >= 0),
  qty_rejected numeric(18, 3) not null default 0 check (qty_rejected >= 0),
  unit_cost numeric(18, 4) not null check (unit_cost >= 0),
  created_at timestamptz not null default now()
);
alter table public.goods_receipt_lines enable row level security;

create table if not exists public.stores (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  code text not null,
  name text not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, code),
  unique (project_id, id)
);
create trigger stores_set_updated_at before update on public.stores for each row execute function public.set_updated_at();
alter table public.stores enable row level security;

alter table public.goods_receipts
  add constraint goods_receipts_store_fk foreign key (store_id) references public.stores (id) on delete restrict,
  add constraint goods_receipts_project_store_fk foreign key (project_id, store_id) references public.stores (project_id, id) on delete restrict;
alter table public.goods_receipt_lines
  add constraint goods_receipt_lines_store_fk foreign key (store_id) references public.stores (id) on delete restrict;

create table if not exists public.stock_transactions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  store_id uuid not null references public.stores (id) on delete restrict,
  material_id uuid not null references public.materials (id) on delete restrict,
  type text not null check (type in ('receipt', 'issue', 'transfer', 'return', 'adjust')),
  qty numeric(18, 3) not null,
  unit_cost numeric(18, 4) not null check (unit_cost >= 0),
  source_type text,
  source_id uuid,
  source_line_id uuid,
  cost_code_id uuid references public.cost_codes (id) on delete restrict,
  txn_date date not null default current_date,
  created_at timestamptz not null default now(),
  unique (source_type, source_id, source_line_id)
);
create index if not exists stock_transactions_store_material_idx on public.stock_transactions (store_id, material_id, created_at);
alter table public.stock_transactions enable row level security;

create or replace view public.stock_balances as
select
  project_id,
  store_id,
  material_id,
  sum(qty) as qty,
  case when sum(qty) > 0 then
    sum(qty * unit_cost) / sum(qty)
  else 0 end as weighted_average_cost
from public.stock_transactions
group by project_id, store_id, material_id;

create table if not exists public.subcontracts (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  subcontractor_id uuid references public.subcontractors (id) on delete restrict,
  number text,
  description text not null,
  value numeric(18, 2) not null check (value >= 0),
  retention_percent numeric(5, 2) not null default 0 check (retention_percent between 0 and 100),
  status text not null default 'Draft' check (status in ('Draft', 'Approved', 'Closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, number)
);
create trigger subcontracts_set_updated_at before update on public.subcontracts for each row execute function public.set_updated_at();
alter table public.subcontracts enable row level security;

create table if not exists public.subcontract_claims (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  subcontract_id uuid not null references public.subcontracts (id) on delete cascade,
  claim_date date not null,
  gross_amount numeric(18, 2) not null check (gross_amount >= 0),
  retention_amount numeric(18, 2) not null default 0 check (retention_amount >= 0),
  net_amount numeric(18, 2) generated always as (gross_amount - retention_amount) stored,
  status text not null default 'Draft' check (status in ('Draft', 'Submitted', 'Approved', 'Rejected')),
  approved_at timestamptz,
  approved_by uuid references public.users (id),
  created_at timestamptz not null default now()
);
alter table public.subcontract_claims enable row level security;
