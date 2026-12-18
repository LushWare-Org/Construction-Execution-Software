alter table public.wbs_nodes drop constraint if exists wbs_nodes_code_check;
alter table public.wbs_nodes add constraint wbs_nodes_code_check check (code ~ '^[A-Za-z0-9._-]+$' and code !~ '^\.|\.$|\.\.');

alter table public.wbs_nodes drop constraint if exists wbs_nodes_type_check;
alter table public.wbs_nodes add constraint wbs_nodes_type_check check (type in ('phase', 'package', 'subpackage', 'area'));

alter table public.wbs_nodes
  add column if not exists description text not null default '' check (char_length(description) <= 4000),
  add column if not exists responsible_department text check (responsible_department is null or char_length(trim(responsible_department)) between 1 and 200),
  add column if not exists priority text not null default 'Normal' check (priority in ('Low', 'Normal', 'High', 'Critical')),
  add column if not exists remarks text not null default '' check (char_length(remarks) <= 4000);

alter table public.project_settings
  add column if not exists wbs_max_depth integer not null default 5 check (wbs_max_depth between 1 and 10);

create or replace function public.set_project_tree_path()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  parent_path public.ltree;
  label text := regexp_replace(new.code, '[^A-Za-z0-9_-]', '_', 'g');
begin
  if new.parent_id is null then
    new.path = label::public.ltree;
  else
    execute format('select path from public.%I where id = $1 and project_id = $2', TG_TABLE_NAME)
      into parent_path using new.parent_id, new.project_id;
    if parent_path is null then raise exception 'Parent tree node not found'; end if;
    new.path = parent_path operator(public.||) label::public.ltree;
  end if;
  return new;
end;
$$;

create table if not exists public.wbs_node_locations (
  project_id uuid not null references public.projects (id) on delete cascade,
  wbs_node_id uuid not null,
  location_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (wbs_node_id, location_id),
  foreign key (project_id, wbs_node_id) references public.wbs_nodes (project_id, id) on delete cascade,
  foreign key (project_id, location_id) references public.locations (project_id, id) on delete restrict
);
create index if not exists wbs_node_locations_location_idx on public.wbs_node_locations (project_id, location_id);

insert into public.wbs_node_locations (project_id, wbs_node_id, location_id)
select project_id, id, location_id from public.wbs_nodes where location_id is not null
on conflict do nothing;

alter table public.wbs_node_locations enable row level security;
revoke all on table public.wbs_node_locations from anon, authenticated;
drop policy if exists wbs_node_locations_project_read on public.wbs_node_locations;
create policy wbs_node_locations_project_read on public.wbs_node_locations for select using (public.has_project_permission(project_id, 'wbs_nodes.view'));
drop policy if exists wbs_node_locations_project_admin on public.wbs_node_locations;
create policy wbs_node_locations_project_admin on public.wbs_node_locations for all using (public.has_project_permission(project_id, 'wbs_nodes.edit')) with check (public.has_project_permission(project_id, 'wbs_nodes.edit'));
