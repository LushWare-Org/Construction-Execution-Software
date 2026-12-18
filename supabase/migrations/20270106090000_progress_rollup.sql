alter table public.project_settings
  add column if not exists progress_method text not null default 'duration'
    check (progress_method in ('duration', 'budget', 'manual'));

alter table public.wbs_nodes
  add column if not exists progress_weight numeric(9, 3)
    check (progress_weight is null or progress_weight > 0);
