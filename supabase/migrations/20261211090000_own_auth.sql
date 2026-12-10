-- Move login from Supabase Auth to our own auth-service.
-- After this migration Supabase is used only as a Postgres database:
--   * users and refresh tokens live in public tables we own
--   * every foreign key points at public.users instead of auth.users
--   * RLS policies are removed; access rules live in the services.
--     RLS stays enabled with no policies, which blocks Supabase's public Data API
--     (anon/authenticated keys) from reading any table.

-- ---------- Users ----------
create table if not exists public.users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email) and char_length(email) between 3 and 320),
  password_hash text,
  full_name text not null default '',
  role text not null default 'member' check (role in ('admin', 'member')),
  is_active boolean not null default true,
  failed_login_count integer not null default 0,
  locked_until timestamptz,
  password_changed_at timestamptz not null default now(),
  last_login_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger users_set_updated_at
  before update on public.users
  for each row execute function public.set_updated_at();

alter table public.users enable row level security;

-- Copy existing Supabase Auth accounts, keeping the same ids so existing rows stay linked.
-- Supabase stores bcrypt hashes, so users keep their current passwords.
do $$
begin
  if to_regclass('auth.users') is not null then
    insert into public.users (id, email, password_hash, created_at)
    select
      u.id,
      coalesce(lower(u.email), u.id::text || '@users.invalid'),
      u.encrypted_password,
      u.created_at
    from auth.users u
    on conflict (id) do nothing;
  end if;
end;
$$;

-- ---------- Refresh tokens ----------
-- Only a SHA-256 hash of each token is stored. Tokens are rotated on every use;
-- a token from the same family used after rotation revokes the whole family.
create table if not exists public.refresh_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  family_id uuid not null,
  token_hash text not null unique,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  replaced_by uuid references public.refresh_tokens (id) on delete set null,
  user_agent text,
  ip_address text,
  created_at timestamptz not null default now()
);

create index if not exists refresh_tokens_user_idx on public.refresh_tokens (user_id);
create index if not exists refresh_tokens_family_idx on public.refresh_tokens (family_id);

alter table public.refresh_tokens enable row level security;

-- ---------- Point foreign keys at public.users ----------
alter table public.projects drop constraint if exists projects_created_by_fkey;
alter table public.projects
  add constraint projects_created_by_fkey
  foreign key (created_by) references public.users (id) on delete set null;

alter table public.project_memberships drop constraint if exists project_memberships_user_id_fkey;
alter table public.project_memberships
  add constraint project_memberships_user_id_fkey
  foreign key (user_id) references public.users (id) on delete cascade;

alter table public.work_orders drop constraint if exists work_orders_created_by_fkey;
alter table public.work_orders
  add constraint work_orders_created_by_fkey
  foreign key (created_by) references public.users (id);

alter table public.work_orders drop constraint if exists work_orders_updated_by_fkey;
alter table public.work_orders
  add constraint work_orders_updated_by_fkey
  foreign key (updated_by) references public.users (id);

alter table public.work_order_events drop constraint if exists work_order_events_actor_id_fkey;
alter table public.work_order_events
  add constraint work_order_events_actor_id_fkey
  foreign key (actor_id) references public.users (id);

-- ---------- Remove Supabase Auth based RLS policies ----------
drop policy if exists projects_select on public.projects;
drop policy if exists projects_insert on public.projects;
drop policy if exists projects_update on public.projects;
drop policy if exists projects_delete on public.projects;
drop policy if exists memberships_select on public.project_memberships;
drop policy if exists memberships_insert on public.project_memberships;
drop policy if exists memberships_update on public.project_memberships;
drop policy if exists memberships_delete on public.project_memberships;
drop policy if exists work_orders_select on public.work_orders;
drop policy if exists work_orders_insert on public.work_orders;
drop policy if exists work_orders_update on public.work_orders;
drop policy if exists work_orders_delete on public.work_orders;
drop policy if exists work_order_events_select on public.work_order_events;

drop function if exists public.current_project_role(uuid);
drop function if exists public.can_read_project(uuid);
drop function if exists public.can_manage_project(uuid);
drop function if exists public.can_write_project(uuid);

-- ---------- Close the Supabase Data API ----------
-- Only the services (connecting as the database owner) may touch these tables.
do $$
declare
  api_role text;
begin
  foreach api_role in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = api_role) then
      execute format(
        'revoke all on table public.users, public.refresh_tokens, public.projects, '
        'public.project_memberships, public.work_orders, public.work_order_events from %I',
        api_role
      );
    end if;
  end loop;
end;
$$;
