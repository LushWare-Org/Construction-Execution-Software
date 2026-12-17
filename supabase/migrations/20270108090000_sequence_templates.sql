create table if not exists public.sequence_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(trim(name)) between 1 and 120),
  description text not null default '' check (char_length(description) <= 1000),
  steps jsonb not null default '[]'::jsonb check (jsonb_typeof(steps) = 'array'),
  created_by uuid references public.users (id) on delete set null,
  updated_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists sequence_templates_set_updated_at on public.sequence_templates;
create trigger sequence_templates_set_updated_at before update on public.sequence_templates
  for each row execute function public.set_updated_at();

alter table public.sequence_templates enable row level security;
revoke all on table public.sequence_templates from anon, authenticated;
drop policy if exists sequence_templates_company_read on public.sequence_templates;
create policy sequence_templates_company_read on public.sequence_templates for select using (public.current_user_id() is not null);
drop policy if exists sequence_templates_company_admin on public.sequence_templates;
create policy sequence_templates_company_admin on public.sequence_templates for all using (public.has_company_permission('company_resources.edit')) with check (public.has_company_permission('company_resources.edit'));
