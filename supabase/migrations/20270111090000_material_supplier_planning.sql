create table if not exists public.supplier_materials (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references public.company_suppliers (id) on delete cascade,
  material_id uuid not null references public.materials (id) on delete cascade,
  lead_time_days smallint not null check (lead_time_days between 0 and 365),
  rate numeric(18, 4) check (rate is null or rate >= 0),
  preferred boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (supplier_id, material_id)
);

create index if not exists supplier_materials_material_idx on public.supplier_materials (material_id);
create unique index if not exists supplier_materials_one_preferred on public.supplier_materials (material_id) where preferred;

alter table public.supplier_materials enable row level security;
revoke all on table public.supplier_materials from anon, authenticated;

create table if not exists public.stock_reorder_levels (
  project_id uuid not null references public.projects (id) on delete cascade,
  material_id uuid not null references public.materials (id) on delete cascade,
  min_qty numeric(18, 3) not null check (min_qty >= 0),
  reorder_qty numeric(18, 3) check (reorder_qty is null or reorder_qty > 0),
  alerted_at timestamptz,
  updated_by uuid references public.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (project_id, material_id)
);

alter table public.stock_reorder_levels enable row level security;
revoke all on table public.stock_reorder_levels from anon, authenticated;
