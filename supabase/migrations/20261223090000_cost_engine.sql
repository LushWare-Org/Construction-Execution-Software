create table if not exists public.labour_rates (
  id uuid primary key default gen_random_uuid(),
  worker_id uuid references public.company_workers (id) on delete cascade,
  trade_id uuid references public.trades (id) on delete cascade,
  regular numeric(18, 4) not null check (regular >= 0),
  overtime numeric(18, 4) not null check (overtime >= 0),
  effective_from date not null,
  effective_to date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (worker_id is not null or trade_id is not null),
  check (effective_to is null or effective_to >= effective_from)
);
create index if not exists labour_rates_worker_effective_idx on public.labour_rates (worker_id, effective_from desc);
create index if not exists labour_rates_trade_effective_idx on public.labour_rates (trade_id, effective_from desc);
create trigger labour_rates_set_updated_at before update on public.labour_rates for each row execute function public.set_updated_at();
alter table public.labour_rates enable row level security;

create table if not exists public.equipment_rates (
  id uuid primary key default gen_random_uuid(),
  equipment_id uuid references public.company_equipment (id) on delete cascade,
  equipment_class text,
  hourly numeric(18, 4) not null check (hourly >= 0),
  idle_hourly numeric(18, 4) not null check (idle_hourly >= 0),
  effective_from date not null,
  effective_to date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (equipment_id is not null or equipment_class is not null),
  check (effective_to is null or effective_to >= effective_from)
);
create index if not exists equipment_rates_equipment_effective_idx on public.equipment_rates (equipment_id, effective_from desc);
create trigger equipment_rates_set_updated_at before update on public.equipment_rates for each row execute function public.set_updated_at();
alter table public.equipment_rates enable row level security;

create table if not exists public.budgets (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  version integer not null default 1,
  type text not null check (type in ('original', 'revised')),
  status text not null default 'Draft' check (status in ('Draft', 'Submitted', 'Approved')),
  submitted_at timestamptz,
  approved_at timestamptz,
  approved_by uuid references public.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, version)
);
create trigger budgets_set_updated_at before update on public.budgets for each row execute function public.set_updated_at();
alter table public.budgets enable row level security;

create table if not exists public.budget_lines (
  id uuid primary key default gen_random_uuid(),
  budget_id uuid not null references public.budgets (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  wbs_node_id uuid references public.wbs_nodes (id) on delete restrict,
  cost_code_id uuid references public.cost_codes (id) on delete restrict,
  category text not null check (category in ('Labour', 'Materials', 'Equipment', 'Subcontract', 'Overheads')),
  qty numeric(18, 3) not null default 0 check (qty >= 0),
  unit_id uuid references public.units (id) on delete restrict,
  hours numeric(18, 2) not null default 0 check (hours >= 0),
  amount numeric(18, 2) not null check (amount >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger budget_lines_set_updated_at before update on public.budget_lines for each row execute function public.set_updated_at();
alter table public.budget_lines enable row level security;

create table if not exists public.commitments (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  wbs_node_id uuid references public.wbs_nodes (id) on delete restrict,
  cost_code_id uuid references public.cost_codes (id) on delete restrict,
  source_type text not null,
  source_id uuid not null,
  source_line_id uuid,
  amount numeric(18, 2) not null check (amount >= 0),
  remaining numeric(18, 2) not null check (remaining >= 0 and remaining <= amount),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger commitments_set_updated_at before update on public.commitments for each row execute function public.set_updated_at();
alter table public.commitments enable row level security;

create table if not exists public.cost_transactions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  wbs_node_id uuid references public.wbs_nodes (id) on delete restrict,
  cost_code_id uuid references public.cost_codes (id) on delete restrict,
  category text not null check (category in ('Labour', 'Materials', 'Equipment', 'Subcontract', 'Overheads')),
  txn_date date not null,
  qty numeric(18, 3) not null default 0,
  unit_id uuid references public.units (id) on delete restrict,
  rate numeric(18, 4) not null check (rate >= 0),
  amount numeric(18, 2) not null,
  source_type text not null,
  source_id uuid not null,
  source_line_id uuid,
  reversal_of uuid references public.cost_transactions (id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (source_type, source_id, source_line_id, reversal_of)
);
create index if not exists cost_transactions_project_date_idx on public.cost_transactions (project_id, txn_date desc);
create index if not exists cost_transactions_cost_code_idx on public.cost_transactions (cost_code_id);
create unique index if not exists cost_transactions_original_source_idx
  on public.cost_transactions (source_type, source_id, source_line_id)
  where reversal_of is null and source_line_id is not null;
create unique index if not exists cost_transactions_reversal_idx
  on public.cost_transactions (reversal_of)
  where reversal_of is not null;
alter table public.cost_transactions enable row level security;

create table if not exists public.forecasts (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  budget_line_id uuid references public.budget_lines (id) on delete cascade,
  period_end date,
  etc_amount numeric(18, 2) check (etc_amount >= 0),
  method text not null default 'cpi' check (method in ('cpi', 'manual')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger forecasts_set_updated_at before update on public.forecasts for each row execute function public.set_updated_at();
alter table public.forecasts enable row level security;

insert into public.budgets (project_id, version, type, status)
select id, 1, 'original', 'Approved'
from public.projects
on conflict (project_id, version) do nothing;

insert into public.budget_lines (budget_id, project_id, cost_code_id, category, qty, hours, amount)
select budget.id, cost.project_id, cost_codes.id, cost.category::text, 0, 0, cost.budget
from public.cost_items cost
join public.projects project on project.id = cost.project_id
join public.budgets budget on budget.project_id = cost.project_id and budget.version = 1
left join public.cost_codes cost_codes on cost_codes.code = cost.cost_code;
