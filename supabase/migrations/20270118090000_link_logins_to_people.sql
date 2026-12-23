create or replace function public.next_employee_no()
returns text
language plpgsql
set search_path = public
as $$
declare
  prefix text := 'E-';
  width integer := 3;
  num bigint := 0;
  candidate text;
begin
  select m[1], length(m[2]), m[2]::bigint
    into prefix, width, num
  from (select regexp_match(trim(employee_no), '^(.*?)([0-9]{1,15})$') as m from public.company_workers) numbered
  where m is not null
  order by m[2]::bigint desc
  limit 1;
  if not found then prefix := 'E-'; width := 3; num := 0; end if;
  loop
    num := num + 1;
    candidate := prefix || lpad(num::text, width, '0');
    exit when not exists (select 1 from public.company_workers where employee_no = candidate);
  end loop;
  return candidate;
end;
$$;

create or replace function public.trade_for_user(p_user uuid)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  jobs text[];
  trade uuid;
  matches integer;
begin
  select array_agg(distinct lower(regexp_replace(r.name, '[^a-zA-Z]', '', 'g')))
    into jobs
  from public.project_memberships m
  join public.roles r on r.id = m.role_id
  where m.user_id = p_user;
  if jobs is null or array_length(jobs, 1) <> 1 or jobs[1] = '' then return null; end if;
  select (array_agg(t.id))[1], count(*)
    into trade, matches
  from public.trades t
  where lower(regexp_replace(t.name, '[^a-zA-Z]', '', 'g')) = jobs[1];
  return case when matches = 1 then trade end;
end;
$$;

create or replace function public.ensure_person_for_user(p_user uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  worker uuid;
  matches integer;
  login record;
  display text;
  plain text;
begin
  select id into worker from public.company_workers where user_id = p_user;
  if worker is not null then return worker; end if;

  select id, email, full_name into login from public.users where id = p_user;
  if not found then return null; end if;

  display := left(coalesce(nullif(trim(login.full_name), ''), split_part(login.email, '@', 1)), 200);
  plain := lower(regexp_replace(display, '[^a-zA-Z]', '', 'g'));

  if plain <> '' then
    select (array_agg(w.id order by w.active desc, w.created_at))[1], count(*)
      into worker, matches
    from public.company_workers w
    where w.user_id is null
      and lower(regexp_replace(w.name, '[^a-zA-Z]', '', 'g')) = plain;
    if matches = 1 then
      update public.company_workers set user_id = p_user, trade_id = coalesce(trade_id, public.trade_for_user(p_user)) where id = worker;
      return worker;
    end if;
    if matches > 1 then return null; end if;
  end if;

  insert into public.company_workers (employee_no, name, trade_id, employment_type, active, user_id)
  values (public.next_employee_no(), display, public.trade_for_user(p_user), 'Employee', true, p_user)
  returning id into worker;
  return worker;
end;
$$;

create or replace function public.users_link_person()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.ensure_person_for_user(new.id);
  return null;
end;
$$;

drop trigger if exists users_link_person on public.users;
create constraint trigger users_link_person
  after insert on public.users
  deferrable initially deferred
  for each row execute function public.users_link_person();

do $$
declare
  login record;
begin
  for login in
    select u.id from public.users u
    where not exists (select 1 from public.company_workers w where w.user_id = u.id)
    order by u.created_at
  loop
    perform public.ensure_person_for_user(login.id);
  end loop;
end;
$$;
