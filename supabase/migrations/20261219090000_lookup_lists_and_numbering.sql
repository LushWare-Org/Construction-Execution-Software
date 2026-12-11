create or replace function public.current_user_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid()
$$;

create or replace function public.has_company_permission(permission_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles user_role
    join public.role_permissions role_permission on role_permission.role_id = user_role.role_id
    where user_role.user_id = auth.uid()
      and role_permission.permission = permission_key
  )
$$;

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

create index if not exists lookup_items_list_sort_idx
  on public.lookup_items (list_id, active, sort, label);

create trigger lookup_lists_set_updated_at
  before update on public.lookup_lists
  for each row execute function public.set_updated_at();

create trigger lookup_items_set_updated_at
  before update on public.lookup_items
  for each row execute function public.set_updated_at();

create trigger numbering_sequences_set_updated_at
  before update on public.numbering_sequences
  for each row execute function public.set_updated_at();

insert into public.lookup_lists (key, name, system)
values
  ('work_order_statuses', 'Work order statuses', true),
  ('priority', 'Priorities', true),
  ('inspection_statuses', 'Inspection statuses', true),
  ('site_issue_types', 'Site issue types', true),
  ('site_issue_priorities', 'Site issue priorities', true)
on conflict (key) do nothing;

insert into public.lookup_items (list_id, value, label, sort)
select list.id, item.value, item.label, item.sort
from public.lookup_lists list
cross join (
  values
    ('Draft', 'Draft', 10),
    ('Released', 'Released', 20),
    ('In Progress', 'In Progress', 30),
    ('On Hold', 'On Hold', 40),
    ('Completed', 'Completed', 50),
    ('Closed', 'Closed', 60)
) item(value, label, sort)
where list.key = 'work_order_statuses'
on conflict (list_id, value) do nothing;

insert into public.lookup_items (list_id, value, label, sort)
select list.id, item.value, item.label, item.sort
from public.lookup_lists list
cross join (
  values ('Low', 'Low', 10), ('Medium', 'Medium', 20), ('High', 'High', 30), ('Critical', 'Critical', 40)
) item(value, label, sort)
where list.key = 'priority'
on conflict (list_id, value) do nothing;

insert into public.lookup_items (list_id, value, label, sort)
select list.id, item.value, item.label, item.sort
from public.lookup_lists list
cross join (
  values ('Open', 'Open', 10), ('Passed', 'Passed', 20), ('Failed', 'Failed', 30), ('Closed', 'Closed', 40)
) item(value, label, sort)
where list.key = 'inspection_statuses'
on conflict (list_id, value) do nothing;

insert into public.lookup_items (list_id, value, label, sort)
select list.id, item.value, item.label, item.sort
from public.lookup_lists list
cross join (
  values ('Safety', 'Safety', 10), ('Quality', 'Quality', 20), ('Access', 'Access', 30), ('Other', 'Other', 40)
) item(value, label, sort)
where list.key = 'site_issue_types'
on conflict (list_id, value) do nothing;

insert into public.lookup_items (list_id, value, label, sort)
select list.id, item.value, item.label, item.sort
from public.lookup_lists list
cross join (
  values ('Low', 'Low', 10), ('Medium', 'Medium', 20), ('High', 'High', 30), ('Critical', 'Critical', 40)
) item(value, label, sort)
where list.key = 'site_issue_priorities'
on conflict (list_id, value) do nothing;

insert into public.numbering_sequences (key, name, pattern)
values
  ('work_orders', 'Work orders', 'WO-{YYYY}-{0000}'),
  ('purchase_orders', 'Purchase orders', 'PO-{YYYY}-{0000}')
on conflict (key) do nothing;

insert into public.role_permissions (role_id, permission)
select role.id, permission
from public.roles role
cross join (
  values ('lookup_lists.view'), ('lookup_lists.edit'), ('lookup_lists.admin'),
         ('numbering_sequences.view'), ('numbering_sequences.edit'), ('numbering_sequences.admin')
) permissions(permission)
where role.key = 'company_admin'
on conflict do nothing;

alter table public.lookup_lists enable row level security;
alter table public.lookup_items enable row level security;
alter table public.numbering_sequences enable row level security;

create policy lookup_lists_company_read on public.lookup_lists
  for select using (public.current_user_id() is not null);

create policy lookup_lists_company_admin on public.lookup_lists
  for all using (public.has_company_permission('lookup_lists.admin'))
  with check (public.has_company_permission('lookup_lists.admin'));

create policy lookup_items_company_read on public.lookup_items
  for select using (public.current_user_id() is not null);

create policy lookup_items_company_admin on public.lookup_items
  for all using (public.has_company_permission('lookup_lists.admin'))
  with check (public.has_company_permission('lookup_lists.admin'));

create policy numbering_sequences_company_read on public.numbering_sequences
  for select using (public.current_user_id() is not null);

create policy numbering_sequences_company_admin on public.numbering_sequences
  for all using (public.has_company_permission('numbering_sequences.admin'))
  with check (public.has_company_permission('numbering_sequences.admin'));
