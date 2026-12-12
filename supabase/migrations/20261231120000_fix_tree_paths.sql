create or replace function public.set_project_tree_path()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  parent_path public.ltree;
begin
  if new.parent_id is null then
    new.path = new.code::public.ltree;
  else
    execute format('select path from public.%I where id = $1 and project_id = $2', TG_TABLE_NAME)
      into parent_path using new.parent_id, new.project_id;
    if parent_path is null then raise exception 'Parent tree node not found'; end if;
    new.path = parent_path operator(public.||) new.code::public.ltree;
  end if;
  return new;
end;
$$;

create or replace function public.refresh_descendant_paths()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.path::text is distinct from new.path::text then
    execute format(
      'update public.%I set path = $1 operator(public.||) public.subpath(path, public.nlevel($3)) where project_id = $2 and path operator(public.<@) $3 and id <> $4',
      TG_TABLE_NAME
    ) using new.path, new.project_id, old.path, new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists locations_refresh_paths on public.locations;
create trigger locations_refresh_paths after update on public.locations for each row execute function public.refresh_descendant_paths();
drop trigger if exists wbs_nodes_refresh_paths on public.wbs_nodes;
create trigger wbs_nodes_refresh_paths after update on public.wbs_nodes for each row execute function public.refresh_descendant_paths();
