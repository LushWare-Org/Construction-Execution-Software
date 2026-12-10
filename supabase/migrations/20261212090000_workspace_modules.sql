create table if not exists public.workspace_module_records (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  module text not null check (module in (
    'wbs', 'planning', 'procurement', 'workforce', 'equipment', 'cost',
    'quality', 'coordination', 'progress', 'reports', 'help'
 )),
  title text not null check (char_length(trim(title)) between 1 and 200),
  subtitle text not null default '' check (char_length(subtitle) <= 500),
  status text not null default 'draft' check (char_length(trim(status)) between 1 and 80),
  details jsonb not null default '{}'::jsonb,
  created_by uuid not null references public.users (id),
  updated_by uuid not null references public.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists workspace_module_records_project_module_idx
  on public.workspace_module_records (project_id, module, updated_at desc);

create trigger workspace_module_records_set_updated_at
  before update on public.workspace_module_records
  for each row execute function public.set_updated_at();

alter table public.workspace_module_records enable row level security;

create table if not exists public.project_settings (
  project_id uuid primary key references public.projects (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 200),
  timezone text not null default 'UTC' check (char_length(trim(timezone)) between 1 and 100),
  currency text not null default 'USD' check (char_length(trim(currency)) between 3 and 12),
  notes text not null default '' check (char_length(notes) <= 2000),
  updated_by uuid not null references public.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger project_settings_set_updated_at
  before update on public.project_settings
  for each row execute function public.set_updated_at();

alter table public.project_settings enable row level security;

revoke all on table public.workspace_module_records, public.project_settings from anon, authenticated;
