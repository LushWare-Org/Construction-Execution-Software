alter table public.company_workers
  add column if not exists user_id uuid references public.users (id) on delete set null;

create unique index if not exists company_workers_user_unique on public.company_workers (user_id) where user_id is not null;
