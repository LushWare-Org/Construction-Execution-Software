create table if not exists public.material_alert_log (
  requirement_id uuid primary key references public.material_requirements (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  status text not null check (status in ('Order soon', 'Delivery late', 'Order now', 'Too late')),
  notified_at timestamptz not null default now()
);

create index if not exists material_alert_log_project_idx on public.material_alert_log (project_id);

alter table public.material_alert_log enable row level security;
revoke all on table public.material_alert_log from anon, authenticated;
