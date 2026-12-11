create table if not exists public.company_settings (
  singleton boolean primary key default true check (singleton),
  name text not null check (char_length(trim(name)) between 1 and 200),
  logo_attachment_id uuid,
  currency text not null default 'USD' check (char_length(trim(currency)) between 3 and 12),
  timezone text not null default 'UTC' check (char_length(trim(timezone)) between 1 and 100),
  week_start text not null default 'Monday' check (week_start in ('Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday')),
  report_header text not null default '',
  updated_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger company_settings_set_updated_at
  before update on public.company_settings
  for each row execute function public.set_updated_at();

insert into public.company_settings (singleton, name, updated_by)
select true, 'CEMS', null
where not exists (select 1 from public.company_settings);

insert into public.role_permissions (role_id, permission)
select role.id, permission
from public.roles role
cross join (
  values ('company_settings.view'), ('company_settings.edit'), ('company_settings.admin')
) permissions(permission)
where role.key = 'company_admin'
on conflict do nothing;

alter table public.company_settings enable row level security;
