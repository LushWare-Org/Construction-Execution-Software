alter table public.materials
  add column if not exists lead_time_days smallint not null default 7 check (lead_time_days between 0 and 365);

alter table public.project_settings
  add column if not exists material_buffer_days smallint not null default 3 check (material_buffer_days between 0 and 60);
