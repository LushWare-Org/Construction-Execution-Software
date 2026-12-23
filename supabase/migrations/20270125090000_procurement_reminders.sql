create table if not exists public.procurement_reminders (
  project_id uuid not null references public.projects (id) on delete cascade,
  subject_type text not null check (subject_type in ('requirement', 'requisition', 'purchase_order', 'material')),
  subject_id uuid not null,
  stage text not null check (stage in ('raise', 'approve_request', 'create_po', 'approve_po', 'reorder', 'confirm_delivery', 'delivery_overdue')),
  due_on date not null,
  level smallint not null default 0 check (level between 0 and 2),
  first_sent_on date,
  last_sent_on date,
  snoozed_until date,
  snoozed_by uuid references public.users (id) on delete set null,
  note text not null default '' check (char_length(note) <= 500),
  updated_at timestamptz not null default now(),
  primary key (project_id, subject_type, subject_id, stage)
);
alter table public.procurement_reminders enable row level security;
revoke all on table public.procurement_reminders from anon, authenticated;

create table if not exists public.procurement_digest_log (
  user_id uuid not null references public.users (id) on delete cascade,
  sent_on date not null,
  items integer not null default 0,
  primary key (user_id, sent_on)
);
alter table public.procurement_digest_log enable row level security;
revoke all on table public.procurement_digest_log from anon, authenticated;

drop table if exists public.material_alert_log;

alter table public.goods_receipt_lines add column if not exists price_note text not null default '' check (char_length(price_note) <= 500);

insert into public.role_permissions (role_id, permission)
select id, 'procurement_escalations.view' from public.roles where scope = 'project' and key = 'project_manager'
on conflict do nothing;

insert into public.role_permission_defaults (role_id, permission)
select id, 'procurement_escalations.view' from public.roles where scope = 'project' and key = 'project_manager'
on conflict do nothing;
