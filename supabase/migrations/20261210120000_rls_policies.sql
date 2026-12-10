create or replace function public.current_project_role(project_uuid uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select role
  from public.project_memberships
  where project_id = project_uuid
    and user_id = auth.uid()
  limit 1;
$$;

create or replace function public.can_read_project(project_uuid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.project_memberships
    where project_id = project_uuid
      and user_id = auth.uid()
  );
$$;

create or replace function public.can_manage_project(project_uuid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.project_memberships
    where project_id = project_uuid
      and user_id = auth.uid()
      and role in ('owner', 'manager')
  );
$$;

create or replace function public.can_write_project(project_uuid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.project_memberships
    where project_id = project_uuid
      and user_id = auth.uid()
      and role in ('owner', 'manager', 'contributor')
  );
$$;

revoke all on function public.current_project_role(uuid) from public;
revoke all on function public.can_read_project(uuid) from public;
revoke all on function public.can_manage_project(uuid) from public;
revoke all on function public.can_write_project(uuid) from public;

grant execute on function public.current_project_role(uuid) to authenticated;
grant execute on function public.can_read_project(uuid) to authenticated;
grant execute on function public.can_manage_project(uuid) to authenticated;
grant execute on function public.can_write_project(uuid) to authenticated;

create policy projects_select on public.projects
  for select to authenticated
  using (public.can_read_project(id));

create policy projects_insert on public.projects
  for insert to authenticated
  with check (created_by = auth.uid());

create policy projects_update on public.projects
  for update to authenticated
  using (public.can_manage_project(id))
  with check (public.can_manage_project(id));

create policy projects_delete on public.projects
  for delete to authenticated
  using (public.current_project_role(id) = 'owner');

create policy memberships_select on public.project_memberships
  for select to authenticated
  using (
    user_id = auth.uid()
    or public.can_manage_project(project_id)
  );

create policy memberships_insert on public.project_memberships
  for insert to authenticated
  with check (
    public.can_manage_project(project_id)
  );

create policy memberships_update on public.project_memberships
  for update to authenticated
  using (public.can_manage_project(project_id))
  with check (public.can_manage_project(project_id));

create policy memberships_delete on public.project_memberships
  for delete to authenticated
  using (
    public.current_project_role(project_id) = 'owner'
  );

create policy work_orders_select on public.work_orders
  for select to authenticated
  using (public.can_read_project(project_id));

create policy work_orders_insert on public.work_orders
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and updated_by = auth.uid()
    and public.can_write_project(project_id)
  );

create policy work_orders_update on public.work_orders
  for update to authenticated
  using (public.can_write_project(project_id))
  with check (
    updated_by = auth.uid()
    and public.can_write_project(project_id)
  );

create policy work_orders_delete on public.work_orders
  for delete to authenticated
  using (public.can_manage_project(project_id));

create policy work_order_events_select on public.work_order_events
  for select to authenticated
  using (public.can_read_project(project_id));
