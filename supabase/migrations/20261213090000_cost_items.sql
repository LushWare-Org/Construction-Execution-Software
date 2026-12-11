create table if not exists public.cost_items (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  cost_code text not null check (char_length(trim(cost_code)) between 1 and 50),
  title text not null check (char_length(trim(title)) between 1 and 200),
  description text not null default '' check (char_length(description) <= 500),
  category text not null check (category in ('Labour', 'Materials', 'Equipment', 'Subcontract', 'Overheads')),
  status text not null default 'Planned' check (status in ('Planned', 'Committed', 'Invoiced', 'Paid')),
  budget numeric(18, 2) not null check (budget >= 0),
  committed numeric(18, 2) not null default 0 check (committed >= 0),
  actual numeric(18, 2) not null default 0 check (actual >= 0),
  created_by uuid not null references public.users (id),
  updated_by uuid not null references public.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, cost_code)
);

create index if not exists cost_items_project_updated_idx on public.cost_items (project_id, updated_at desc);

create trigger cost_items_set_updated_at
  before update on public.cost_items
  for each row execute function public.set_updated_at();

alter table public.cost_items enable row level security;

create table if not exists public.cost_item_events (
  id uuid primary key default gen_random_uuid(),
  cost_item_id uuid not null,
  project_id uuid not null references public.projects (id) on delete cascade,
  event_type text not null check (event_type in ('created', 'updated', 'deleted')),
  changes jsonb not null default '{}'::jsonb,
  actor_id uuid not null references public.users (id),
  created_at timestamptz not null default now()
);

create index if not exists cost_item_events_project_created_idx on public.cost_item_events (project_id, created_at desc);
create index if not exists cost_item_events_item_created_idx on public.cost_item_events (cost_item_id, created_at desc);

alter table public.cost_item_events enable row level security;

with moved as (
  insert into public.cost_items (
    project_id, cost_code, title, description, category, status,
    budget, committed, actual, created_by, updated_by, created_at, updated_at
  )
  select
    project_id,
    details ->> 'cost_code',
    title,
    subtitle,
    details ->> 'category',
    status,
    coalesce((details ->> 'budget')::numeric, 0),
    coalesce((details ->> 'committed')::numeric, 0),
    coalesce((details ->> 'actual')::numeric, 0),
    created_by, updated_by, created_at, updated_at
  from public.workspace_module_records
  where module = 'cost'
  on conflict (project_id, cost_code) do nothing
  returning *
)
insert into public.cost_item_events (cost_item_id, project_id, event_type, changes, actor_id, created_at)
select id, project_id, 'created',
  jsonb_build_object('cost_code', cost_code, 'title', title, 'category', category, 'status', status,
    'budget', budget, 'committed', committed, 'actual', actual),
  created_by, created_at
from moved;

delete from public.workspace_module_records where module = 'cost';

alter table public.workspace_module_records drop constraint if exists workspace_module_records_module_check;
alter table public.workspace_module_records add constraint workspace_module_records_module_check check (module in (
  'wbs', 'planning', 'procurement', 'workforce', 'equipment',
  'quality', 'coordination', 'progress', 'reports', 'help'
));

revoke all on table public.cost_items, public.cost_item_events from anon, authenticated;
