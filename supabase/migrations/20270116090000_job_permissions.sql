create table if not exists public.role_permission_defaults (
  role_id uuid not null references public.roles (id) on delete cascade,
  permission text not null,
  primary key (role_id, permission)
);

insert into public.role_permission_defaults (role_id, permission)
select rp.role_id, rp.permission
from public.role_permissions rp
join public.roles r on r.id = rp.role_id
where r.system and r.scope = 'project'
on conflict do nothing;

create table if not exists public.role_changes (
  id uuid primary key default gen_random_uuid(),
  role_id uuid references public.roles (id) on delete set null,
  role_name text not null,
  change text not null check (change in ('Changed', 'Copied', 'Reset', 'Renamed', 'Deleted')),
  added text[] not null default '{}',
  removed text[] not null default '{}',
  note text not null default '',
  actor_id uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists role_changes_role_created_idx on public.role_changes (role_id, created_at desc);
create index if not exists role_changes_created_idx on public.role_changes (created_at desc);

alter table public.role_permission_defaults enable row level security;
alter table public.role_changes enable row level security;
