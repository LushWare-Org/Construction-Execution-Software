create table if not exists public.daily_logs (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  work_order_id uuid references public.work_orders (id) on delete restrict,
  crew_id uuid references public.company_crews (id) on delete restrict,
  log_date date not null,
  foreman_user_id uuid not null references public.users (id),
  weather text,
  shift text,
  summary text,
  status text not null default 'Draft'
    check (status in ('Draft', 'Submitted', 'Approved', 'Rejected')),
  submitted_at timestamptz,
  approved_at timestamptz,
  approved_by uuid references public.users (id),
  rejected_at timestamptz,
  rejected_by uuid references public.users (id),
  rejection_reason text,
  created_by uuid not null references public.users (id),
  updated_by uuid not null references public.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, work_order_id, log_date)
);

create index if not exists daily_logs_project_date_status_idx on public.daily_logs (project_id, log_date desc, status);
create trigger daily_logs_set_updated_at before update on public.daily_logs for each row execute function public.set_updated_at();
alter table public.daily_logs enable row level security;

create table if not exists public.daily_log_quantities (
  id uuid primary key default gen_random_uuid(),
  daily_log_id uuid not null references public.daily_logs (id) on delete cascade,
  work_order_id uuid references public.work_orders (id) on delete restrict,
  wbs_node_id uuid references public.wbs_nodes (id) on delete restrict,
  cost_code_id uuid references public.cost_codes (id) on delete restrict,
  qty numeric(18, 3) not null check (qty >= 0),
  unit_id uuid references public.units (id) on delete restrict,
  notes text,
  created_at timestamptz not null default now()
);
alter table public.daily_log_quantities enable row level security;

create table if not exists public.daily_log_labour (
  id uuid primary key default gen_random_uuid(),
  daily_log_id uuid not null references public.daily_logs (id) on delete cascade,
  worker_id uuid references public.company_workers (id) on delete restrict,
  trade_id uuid references public.trades (id) on delete restrict,
  cost_code_id uuid references public.cost_codes (id) on delete restrict,
  regular_hours numeric(6, 2) not null default 0 check (regular_hours >= 0),
  ot_hours numeric(6, 2) not null default 0 check (ot_hours >= 0),
  notes text,
  created_at timestamptz not null default now()
);
alter table public.daily_log_labour enable row level security;

create table if not exists public.daily_log_equipment (
  id uuid primary key default gen_random_uuid(),
  daily_log_id uuid not null references public.daily_logs (id) on delete cascade,
  equipment_id uuid references public.company_equipment (id) on delete restrict,
  cost_code_id uuid references public.cost_codes (id) on delete restrict,
  worked_hours numeric(6, 2) not null default 0 check (worked_hours >= 0),
  idle_hours numeric(6, 2) not null default 0 check (idle_hours >= 0),
  meter_reading numeric(18, 3),
  notes text,
  created_at timestamptz not null default now()
);
alter table public.daily_log_equipment enable row level security;

create table if not exists public.daily_log_materials (
  id uuid primary key default gen_random_uuid(),
  daily_log_id uuid not null references public.daily_logs (id) on delete cascade,
  material_id uuid references public.materials (id) on delete restrict,
  store_id uuid,
  cost_code_id uuid references public.cost_codes (id) on delete restrict,
  qty numeric(18, 3) not null check (qty >= 0),
  unit_id uuid references public.units (id) on delete restrict,
  notes text,
  created_at timestamptz not null default now()
);
alter table public.daily_log_materials enable row level security;

create table if not exists public.daily_log_delays (
  id uuid primary key default gen_random_uuid(),
  daily_log_id uuid not null references public.daily_logs (id) on delete cascade,
  reason text not null,
  hours numeric(6, 2) not null check (hours >= 0),
  constraint_id uuid,
  note text,
  created_at timestamptz not null default now()
);
alter table public.daily_log_delays enable row level security;

create table if not exists public.attachments (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references public.projects (id) on delete cascade,
  entity_type text not null,
  entity_id uuid not null,
  provider text not null default 'cloudinary',
  public_id text not null,
  secure_url text not null,
  resource_type text not null default 'image',
  format text,
  filename text,
  mime_type text,
  size_bytes bigint,
  uploaded_by uuid not null references public.users (id),
  created_at timestamptz not null default now(),
  unique (provider, public_id)
);
create index if not exists attachments_entity_idx on public.attachments (entity_type, entity_id);
alter table public.attachments enable row level security;

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  type text not null,
  entity_type text,
  entity_id uuid,
  title text not null,
  message text,
  read_at timestamptz,
  email_sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_read_idx on public.notifications (user_id, read_at, created_at desc);
alter table public.notifications enable row level security;

create table if not exists public.timesheets (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  week_start date not null,
  worker_id uuid not null references public.company_workers (id),
  status text not null default 'Draft' check (status in ('Draft', 'Submitted', 'Approved', 'Rejected')),
  submitted_at timestamptz,
  approved_at timestamptz,
  approved_by uuid references public.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, week_start, worker_id)
);
create trigger timesheets_set_updated_at before update on public.timesheets for each row execute function public.set_updated_at();
alter table public.timesheets enable row level security;

create table if not exists public.timesheet_lines (
  id uuid primary key default gen_random_uuid(),
  timesheet_id uuid not null references public.timesheets (id) on delete cascade,
  log_date date not null,
  cost_code_id uuid references public.cost_codes (id) on delete restrict,
  regular_hours numeric(6, 2) not null default 0 check (regular_hours >= 0),
  ot_hours numeric(6, 2) not null default 0 check (ot_hours >= 0),
  source_daily_log_id uuid references public.daily_logs (id) on delete restrict,
  source_line_id uuid,
  created_at timestamptz not null default now(),
  unique (timesheet_id, log_date, source_line_id)
);
alter table public.timesheet_lines enable row level security;

insert into public.role_permissions (role_id, permission)
select role.id, permission.permission
from public.roles role
cross join (
  values
    ('daily_logs.view'), ('daily_logs.create'), ('daily_logs.edit'), ('daily_logs.delete'), ('daily_logs.approve'),
    ('timesheets.view'), ('timesheets.create'), ('timesheets.edit'), ('timesheets.delete'), ('timesheets.approve'),
    ('attachments.view'), ('attachments.create'), ('attachments.delete'),
    ('notifications.view'), ('notifications.create')
) as permission(permission)
where role.key in ('company_admin', 'project_manager', 'planner', 'site_engineer', 'foreman', 'qa_qc')
on conflict do nothing;

insert into public.role_permissions (role_id, permission)
select role.id, permission.permission
from public.roles role
cross join (
  values ('daily_logs.view'), ('timesheets.view'), ('attachments.view'), ('notifications.view')
) as permission(permission)
where role.key = 'viewer'
on conflict do nothing;
