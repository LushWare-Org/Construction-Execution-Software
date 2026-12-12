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
create or replace trigger timesheets_set_updated_at before update on public.timesheets for each row execute function public.set_updated_at();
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

create table if not exists public.lookup_lists (
  id uuid primary key default gen_random_uuid(),
  key text not null unique check (char_length(trim(key)) between 1 and 100),
  name text not null check (char_length(trim(name)) between 1 and 200),
  system boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.lookup_items (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.lookup_lists (id) on delete cascade,
  value text not null check (char_length(trim(value)) between 1 and 100),
  label text not null check (char_length(trim(label)) between 1 and 200),
  sort integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (list_id, value)
);

create table if not exists public.numbering_sequences (
  key text primary key check (char_length(trim(key)) between 1 and 100),
  name text not null check (char_length(trim(name)) between 1 and 200),
  pattern text not null check (char_length(trim(pattern)) between 1 and 200),
  next_value bigint not null default 1 check (next_value > 0),
  reset_policy text not null default 'never' check (reset_policy in ('never', 'yearly')),
  reset_year integer,
  updated_at timestamptz not null default now()
);

create index if not exists lookup_items_list_sort_idx on public.lookup_items (list_id, active, sort, label);
create or replace trigger lookup_lists_set_updated_at before update on public.lookup_lists for each row execute function public.set_updated_at();
create or replace trigger lookup_items_set_updated_at before update on public.lookup_items for each row execute function public.set_updated_at();
create or replace trigger numbering_sequences_set_updated_at before update on public.numbering_sequences for each row execute function public.set_updated_at();

insert into public.lookup_lists (key, name, system) values
  ('work_order_statuses', 'Work order statuses', true),
  ('priority', 'Priorities', true),
  ('inspection_statuses', 'Inspection statuses', true),
  ('site_issue_types', 'Site issue types', true),
  ('site_issue_priorities', 'Site issue priorities', true)
on conflict (key) do nothing;

insert into public.lookup_items (list_id, value, label, sort)
select list.id, item.value, item.value, item.sort
from (
  values
    ('work_order_statuses', 'Draft', 10), ('work_order_statuses', 'Released', 20), ('work_order_statuses', 'In Progress', 30),
    ('work_order_statuses', 'On Hold', 40), ('work_order_statuses', 'Completed', 50), ('work_order_statuses', 'Closed', 60),
    ('priority', 'Low', 10), ('priority', 'Medium', 20), ('priority', 'High', 30), ('priority', 'Critical', 40),
    ('inspection_statuses', 'Open', 10), ('inspection_statuses', 'Passed', 20), ('inspection_statuses', 'Failed', 30), ('inspection_statuses', 'Closed', 40),
    ('site_issue_types', 'Safety', 10), ('site_issue_types', 'Quality', 20), ('site_issue_types', 'Access', 30), ('site_issue_types', 'Other', 40),
    ('site_issue_priorities', 'Low', 10), ('site_issue_priorities', 'Medium', 20), ('site_issue_priorities', 'High', 30), ('site_issue_priorities', 'Critical', 40)
) as item(list_key, value, sort)
join public.lookup_lists list on list.key = item.list_key
on conflict (list_id, value) do nothing;

insert into public.numbering_sequences (key, name, pattern) values
  ('work_orders', 'Work orders', 'WO-{YYYY}-{0000}'),
  ('purchase_orders', 'Purchase orders', 'PO-{YYYY}-{0000}')
on conflict (key) do nothing;

alter table public.lookup_lists enable row level security;
alter table public.lookup_items enable row level security;
alter table public.numbering_sequences enable row level security;

drop policy if exists lookup_lists_company_read on public.lookup_lists;
create policy lookup_lists_company_read on public.lookup_lists for select using (public.current_user_id() is not null);
drop policy if exists lookup_lists_company_admin on public.lookup_lists;
create policy lookup_lists_company_admin on public.lookup_lists for all
  using (public.has_company_permission('lookup_lists.admin')) with check (public.has_company_permission('lookup_lists.admin'));
drop policy if exists lookup_items_company_read on public.lookup_items;
create policy lookup_items_company_read on public.lookup_items for select using (public.current_user_id() is not null);
drop policy if exists lookup_items_company_admin on public.lookup_items;
create policy lookup_items_company_admin on public.lookup_items for all
  using (public.has_company_permission('lookup_lists.admin')) with check (public.has_company_permission('lookup_lists.admin'));
drop policy if exists numbering_sequences_company_read on public.numbering_sequences;
create policy numbering_sequences_company_read on public.numbering_sequences for select using (public.current_user_id() is not null);
drop policy if exists numbering_sequences_company_admin on public.numbering_sequences;
create policy numbering_sequences_company_admin on public.numbering_sequences for all
  using (public.has_company_permission('numbering_sequences.admin')) with check (public.has_company_permission('numbering_sequences.admin'));

insert into public.role_permissions (role_id, permission)
select role.id, grant_row.permission
from (
  values
    ('company_admin', 'timesheets.view'), ('company_admin', 'timesheets.create'), ('company_admin', 'timesheets.edit'), ('company_admin', 'timesheets.delete'), ('company_admin', 'timesheets.approve'),
    ('project_manager', 'timesheets.view'), ('project_manager', 'timesheets.create'), ('project_manager', 'timesheets.edit'), ('project_manager', 'timesheets.delete'), ('project_manager', 'timesheets.approve'),
    ('site_engineer', 'timesheets.view'), ('site_engineer', 'timesheets.create'), ('site_engineer', 'timesheets.edit'), ('site_engineer', 'timesheets.delete'), ('site_engineer', 'timesheets.approve'),
    ('planner', 'timesheets.view'), ('planner', 'timesheets.create'), ('planner', 'timesheets.edit'),
    ('foreman', 'timesheets.view'), ('foreman', 'timesheets.create'), ('foreman', 'timesheets.edit'),
    ('qa_qc', 'timesheets.view'), ('qa_qc', 'timesheets.create'), ('qa_qc', 'timesheets.edit'),
    ('cost_controller', 'timesheets.view'), ('viewer', 'timesheets.view'),
    ('company_admin', 'lookup_lists.view'), ('company_admin', 'lookup_lists.edit'), ('company_admin', 'lookup_lists.admin'),
    ('company_admin', 'numbering_sequences.view'), ('company_admin', 'numbering_sequences.edit'), ('company_admin', 'numbering_sequences.admin')
) as grant_row(role_key, permission)
join public.roles role on role.key = grant_row.role_key
on conflict do nothing;
