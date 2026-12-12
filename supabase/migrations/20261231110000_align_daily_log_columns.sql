do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'daily_logs' and column_name = 'notes')
    and not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'daily_logs' and column_name = 'summary') then
    alter table public.daily_logs rename column notes to summary;
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'daily_log_delays' and column_name = 'notes')
    and not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'daily_log_delays' and column_name = 'note') then
    alter table public.daily_log_delays rename column notes to note;
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'attachments' and column_name = 'provider_public_id')
    and not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'attachments' and column_name = 'public_id') then
    alter table public.attachments rename column provider_public_id to public_id;
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'notifications' and column_name = 'body')
    and not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'notifications' and column_name = 'message') then
    alter table public.notifications rename column body to message;
  end if;
end $$;

alter table public.daily_logs add column if not exists summary text;
alter table public.daily_logs alter column shift drop not null;
alter table public.daily_log_delays add column if not exists note text;
alter table public.daily_log_quantities add column if not exists work_order_id uuid references public.work_orders (id) on delete restrict;
alter table public.attachments add column if not exists public_id text;
alter table public.attachments add column if not exists resource_type text not null default 'image';
alter table public.attachments add column if not exists format text;
alter table public.notifications add column if not exists message text;
create unique index if not exists attachments_provider_public_id_key on public.attachments (provider, public_id);
create index if not exists attachments_entity_idx on public.attachments (entity_type, entity_id);
