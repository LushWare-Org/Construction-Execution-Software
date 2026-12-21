alter table public.project_settings
  add column if not exists approval_days smallint not null default 2 check (approval_days between 0 and 30),
  add column if not exists quote_days smallint not null default 3 check (quote_days between 0 and 30),
  add column if not exists escalate_pm_days smallint not null default 2 check (escalate_pm_days between 1 and 30),
  add column if not exists escalate_director_days smallint not null default 5 check (escalate_director_days between 1 and 60),
  add column if not exists procurement_owner_id uuid references public.users (id) on delete set null,
  add column if not exists auto_draft_requisitions boolean not null default true,
  add column if not exists receipt_tolerance_pct smallint not null default 0 check (receipt_tolerance_pct between 0 and 50);

alter table public.project_settings drop constraint if exists project_settings_escalation_order;
alter table public.project_settings add constraint project_settings_escalation_order check (escalate_director_days > escalate_pm_days);

create table if not exists public.procurement_owners (
  project_id uuid not null references public.projects (id) on delete cascade,
  category text not null check (char_length(trim(category)) between 1 and 100),
  user_id uuid not null references public.users (id) on delete cascade,
  updated_by uuid references public.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (project_id, category)
);
alter table public.procurement_owners enable row level security;
revoke all on table public.procurement_owners from anon, authenticated;

alter table public.material_requirements add column if not exists owner_id uuid references public.users (id) on delete set null;

alter table public.requisitions add column if not exists auto_drafted boolean not null default false;
alter table public.requisition_lines add column if not exists material_requirement_id uuid references public.material_requirements (id) on delete set null;
create index if not exists requisition_lines_requirement_idx on public.requisition_lines (material_requirement_id) where material_requirement_id is not null;
