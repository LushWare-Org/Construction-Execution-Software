create table if not exists public.audit_events (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  entity text not null,
  entity_id uuid not null,
  entity_label text not null default '',
  event_type text not null check (event_type in ('created', 'updated', 'deleted')),
  changes jsonb not null default '{}'::jsonb,
  actor_id uuid not null references public.users (id),
  created_at timestamptz not null default now()
);

create index if not exists audit_events_project_entity_created_idx on public.audit_events (project_id, entity, created_at desc);
create index if not exists audit_events_entity_id_created_idx on public.audit_events (entity_id, created_at desc);
alter table public.audit_events enable row level security;

insert into public.audit_events (id, project_id, entity, entity_id, entity_label, event_type, changes, actor_id, created_at)
select e.id, e.project_id, 'cost_items', e.cost_item_id, coalesce(c.title, e.changes ->> 'title', 'Removed'),
  e.event_type, e.changes, e.actor_id, e.created_at
from public.cost_item_events e
left join public.cost_items c on c.id = e.cost_item_id
on conflict (id) do nothing;

drop table public.cost_item_events;

alter table public.cost_items drop constraint if exists cost_items_description_check;
alter table public.cost_items add constraint cost_items_description_check check (char_length(description) <= 1000);
alter table public.cost_items alter column committed drop not null, alter column actual drop not null;

create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 200),
  notes text not null default '' check (char_length(notes) <= 1000),
  category text not null check (category in ('Materials', 'Plant hire', 'Subcontract', 'Services')),
  contact_name text check (char_length(contact_name) <= 200),
  phone text check (char_length(phone) <= 200),
  email text check (char_length(email) <= 200),
  status text not null default 'Active' check (status in ('Active', 'On hold', 'Inactive')),
  created_by uuid not null references public.users (id),
  updated_by uuid not null references public.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, name),
  unique (project_id, id)
);

create table if not exists public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  material text not null check (char_length(trim(material)) between 1 and 200),
  specification text not null default '' check (char_length(specification) <= 1000),
  supplier_id uuid,
  po_number text check (char_length(trim(po_number)) between 1 and 200),
  quantity numeric(18, 3) not null check (quantity >= 0),
  unit text not null check (char_length(trim(unit)) between 1 and 200),
  order_value numeric(18, 2) check (order_value >= 0),
  required_date date,
  status text not null default 'Requested' check (status in ('Requested', 'Ordered', 'In transit', 'Delivered', 'Cancelled')),
  created_by uuid not null references public.users (id),
  updated_by uuid not null references public.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, po_number),
  unique (project_id, id),
  foreign key (project_id, supplier_id) references public.suppliers (project_id, id) on delete restrict
);

create table if not exists public.deliveries (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  delivery_note text not null check (char_length(trim(delivery_note)) between 1 and 200),
  remarks text not null default '' check (char_length(remarks) <= 1000),
  purchase_order_id uuid not null,
  delivered_date date not null,
  quantity_received numeric(18, 3) not null check (quantity_received >= 0),
  received_by text check (char_length(received_by) <= 200),
  status text not null default 'Accepted' check (status in ('Accepted', 'Partial', 'Rejected')),
  created_by uuid not null references public.users (id),
  updated_by uuid not null references public.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (project_id, purchase_order_id) references public.purchase_orders (project_id, id) on delete restrict
);

create table if not exists public.crews (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 200),
  assignment text not null default '' check (char_length(assignment) <= 1000),
  trade text not null check (trade in ('General labour', 'Carpenter', 'Mason', 'Steel fixer', 'Electrician', 'Plumber', 'Plant operator', 'Supervisor')),
  headcount numeric(18, 3) not null check (headcount >= 0),
  supervisor text check (char_length(supervisor) <= 200),
  area text check (char_length(area) <= 200),
  daily_cost numeric(18, 2) check (daily_cost >= 0),
  status text not null default 'Active' check (status in ('Active', 'Off site', 'Demobilized')),
  created_by uuid not null references public.users (id),
  updated_by uuid not null references public.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, name),
  unique (project_id, id)
);

create table if not exists public.attendance_records (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  crew_id uuid not null,
  notes text not null default '' check (char_length(notes) <= 1000),
  attendance_date date not null,
  present numeric(18, 3) not null check (present >= 0),
  absent numeric(18, 3) check (absent >= 0),
  hours numeric(18, 3) check (hours >= 0),
  status text not null default 'Draft' check (status in ('Draft', 'Approved')),
  created_by uuid not null references public.users (id),
  updated_by uuid not null references public.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, crew_id, attendance_date),
  foreign key (project_id, crew_id) references public.crews (project_id, id) on delete restrict
);

create table if not exists public.equipment (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 200),
  description text not null default '' check (char_length(description) <= 1000),
  asset_tag text not null check (char_length(trim(asset_tag)) between 1 and 200),
  category text not null check (category in ('Earthmoving', 'Lifting', 'Concrete', 'Compaction', 'Transport', 'Power & pumps')),
  operator text check (char_length(operator) <= 200),
  hours_used numeric(18, 3) check (hours_used >= 0),
  next_service date,
  daily_rate numeric(18, 2) check (daily_rate >= 0),
  status text not null default 'Operating' check (status in ('Operating', 'Idle', 'Service due', 'Under repair', 'Off hired')),
  created_by uuid not null references public.users (id),
  updated_by uuid not null references public.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, asset_tag),
  unique (project_id, id)
);

create table if not exists public.service_records (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  equipment_id uuid not null,
  notes text not null default '' check (char_length(notes) <= 1000),
  service_date date not null,
  service_type text not null check (service_type in ('Scheduled service', 'Repair', 'Inspection', 'Breakdown')),
  performed_by text check (char_length(performed_by) <= 200),
  cost numeric(18, 2) check (cost >= 0),
  status text not null default 'Scheduled' check (status in ('Scheduled', 'Completed')),
  created_by uuid not null references public.users (id),
  updated_by uuid not null references public.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (project_id, equipment_id) references public.equipment (project_id, id) on delete restrict
);

do $$
declare
  t text;
begin
  foreach t in array array['suppliers', 'purchase_orders', 'deliveries', 'crews', 'attendance_records', 'equipment', 'service_records'] loop
    execute format('create index if not exists %1$s_project_updated_idx on public.%1$s (project_id, updated_at desc)', t);
    execute format('create trigger %1$s_set_updated_at before update on public.%1$s for each row execute function public.set_updated_at()', t);
    execute format('alter table public.%s enable row level security', t);
    execute format('revoke all on table public.%s from anon, authenticated', t);
  end loop;
end $$;

create index if not exists purchase_orders_supplier_idx on public.purchase_orders (supplier_id);
create index if not exists deliveries_purchase_order_idx on public.deliveries (purchase_order_id);
create index if not exists attendance_records_crew_idx on public.attendance_records (crew_id, attendance_date desc);
create index if not exists service_records_equipment_idx on public.service_records (equipment_id, service_date desc);

with source as (
  select project_id, trim(details ->> 'supplier') as name, min(created_at) as created_at,
    (array_agg(created_by order by created_at))[1] as created_by
  from public.workspace_module_records
  where module = 'procurement' and coalesce(trim(details ->> 'supplier'), '') <> ''
  group by project_id, trim(details ->> 'supplier')
), moved as (
  insert into public.suppliers (project_id, name, category, created_by, updated_by, created_at, updated_at)
  select project_id, name, 'Materials', created_by, created_by, created_at, created_at from source
  on conflict (project_id, name) do nothing
  returning *
)
insert into public.audit_events (project_id, entity, entity_id, entity_label, event_type, changes, actor_id, created_at)
select project_id, 'suppliers', id, name, 'created',
  to_jsonb(moved) - array['id', 'project_id', 'created_by', 'updated_by', 'created_at', 'updated_at'], created_by, created_at
from moved;

with moved as (
  insert into public.purchase_orders (project_id, material, specification, supplier_id, po_number, quantity, unit,
    order_value, required_date, status, created_by, updated_by, created_at, updated_at)
  select r.project_id, r.title, r.subtitle, s.id, nullif(trim(r.details ->> 'po_number'), ''),
    coalesce((r.details ->> 'quantity')::numeric, 0), coalesce(nullif(trim(r.details ->> 'unit'), ''), 'nr'),
    (r.details ->> 'order_value')::numeric, (r.details ->> 'required_date')::date, r.status,
    r.created_by, r.updated_by, r.created_at, r.updated_at
  from public.workspace_module_records r
  left join public.suppliers s on s.project_id = r.project_id and s.name = trim(r.details ->> 'supplier')
  where r.module = 'procurement'
  on conflict (project_id, po_number) do nothing
  returning *
)
insert into public.audit_events (project_id, entity, entity_id, entity_label, event_type, changes, actor_id, created_at)
select project_id, 'purchase_orders', id, material, 'created',
  to_jsonb(moved) - array['id', 'project_id', 'created_by', 'updated_by', 'created_at', 'updated_at'], created_by, created_at
from moved;

with moved as (
  insert into public.crews (project_id, name, assignment, trade, headcount, supervisor, area, daily_cost,
    status, created_by, updated_by, created_at, updated_at)
  select project_id, title, subtitle, details ->> 'trade', coalesce((details ->> 'headcount')::numeric, 0),
    nullif(trim(details ->> 'supervisor'), ''), nullif(trim(details ->> 'area'), ''), (details ->> 'daily_cost')::numeric,
    status, created_by, updated_by, created_at, updated_at
  from public.workspace_module_records
  where module = 'workforce'
  on conflict (project_id, name) do nothing
  returning *
)
insert into public.audit_events (project_id, entity, entity_id, entity_label, event_type, changes, actor_id, created_at)
select project_id, 'crews', id, name, 'created',
  to_jsonb(moved) - array['id', 'project_id', 'created_by', 'updated_by', 'created_at', 'updated_at'], created_by, created_at
from moved;

with moved as (
  insert into public.equipment (project_id, name, description, asset_tag, category, operator, hours_used, next_service,
    daily_rate, status, created_by, updated_by, created_at, updated_at)
  select project_id, title, subtitle, details ->> 'asset_tag', details ->> 'category', nullif(trim(details ->> 'operator'), ''),
    (details ->> 'hours_used')::numeric, (details ->> 'next_service')::date, (details ->> 'daily_rate')::numeric,
    status, created_by, updated_by, created_at, updated_at
  from public.workspace_module_records
  where module = 'equipment'
  on conflict (project_id, asset_tag) do nothing
  returning *
)
insert into public.audit_events (project_id, entity, entity_id, entity_label, event_type, changes, actor_id, created_at)
select project_id, 'equipment', id, name, 'created',
  to_jsonb(moved) - array['id', 'project_id', 'created_by', 'updated_by', 'created_at', 'updated_at'], created_by, created_at
from moved;

delete from public.workspace_module_records where module in ('procurement', 'workforce', 'equipment');

alter table public.workspace_module_records drop constraint if exists workspace_module_records_module_check;
alter table public.workspace_module_records add constraint workspace_module_records_module_check check (module in (
  'wbs', 'planning', 'quality', 'coordination', 'progress', 'reports', 'help'
));

revoke all on table public.audit_events from anon, authenticated;
