alter table public.work_orders
  add column if not exists wbs_node_id uuid,
  add column if not exists activity_id uuid,
  add column if not exists location_id uuid,
  add column if not exists cost_code_id uuid,
  add column if not exists crew_id uuid,
  add column if not exists planned_start date,
  add column if not exists planned_finish date,
  add column if not exists instructions text,
  add column if not exists priority text not null default 'Normal'
    check (priority in ('Low', 'Normal', 'High', 'Urgent')),
  add column if not exists rework boolean not null default false;

alter table public.work_orders
  add constraint work_orders_wbs_node_fk
  foreign key (project_id, wbs_node_id) references public.wbs_nodes (project_id, id) on delete restrict,
  add constraint work_orders_activity_fk
  foreign key (activity_id) references public.schedule_activities (id) on delete restrict,
  add constraint work_orders_location_fk
  foreign key (project_id, location_id) references public.locations (project_id, id) on delete restrict,
  add constraint work_orders_cost_code_fk
  foreign key (cost_code_id) references public.cost_codes (id) on delete restrict,
  add constraint work_orders_crew_fk
  foreign key (crew_id) references public.company_crews (id) on delete restrict,
  add constraint work_orders_dates_check
  check (planned_start is null or planned_finish is null or planned_finish >= planned_start);

create table if not exists public.work_order_assignments (
  id uuid primary key default gen_random_uuid(),
  work_order_id uuid not null references public.work_orders (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  assignment_type text not null check (assignment_type in ('crew', 'equipment', 'material')),
  ref_id uuid not null,
  qty numeric(18, 3) check (qty is null or qty >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (work_order_id, assignment_type, ref_id)
);

create trigger work_order_assignments_set_updated_at
  before update on public.work_order_assignments
  for each row execute function public.set_updated_at();

alter table public.work_order_assignments enable row level security;

create table if not exists public.work_order_constraints (
  id uuid primary key default gen_random_uuid(),
  work_order_id uuid,
  activity_id uuid,
  project_id uuid not null references public.projects (id) on delete cascade,
  type text not null check (char_length(trim(type)) between 1 and 100),
  description text not null check (char_length(trim(description)) between 1 and 1000),
  source_entity text,
  source_id uuid,
  owner_user_id uuid references public.users (id) on delete set null,
  due_date date,
  status text not null default 'Open'
    check (status in ('Open', 'Cleared')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (work_order_id is not null or activity_id is not null)
);

create index if not exists work_order_constraints_project_status_idx
  on public.work_order_constraints (project_id, status, due_date);

create trigger work_order_constraints_set_updated_at
  before update on public.work_order_constraints
  for each row execute function public.set_updated_at();

alter table public.work_order_constraints enable row level security;
