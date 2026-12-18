alter table public.schedule_dependencies
  add column if not exists link_type text not null default 'FS' check (link_type in ('FS', 'SS', 'FF', 'SF')),
  add column if not exists location_id uuid;

alter table public.schedule_dependencies drop constraint if exists schedule_dependencies_location_fk;
alter table public.schedule_dependencies add constraint schedule_dependencies_location_fk
  foreign key (project_id, location_id) references public.locations (project_id, id) on delete restrict;

alter table public.work_order_constraints add column if not exists required_for text not null default 'start' check (required_for in ('start', 'finish'));
create index if not exists work_order_constraints_activity_idx on public.work_order_constraints (activity_id) where activity_id is not null;
