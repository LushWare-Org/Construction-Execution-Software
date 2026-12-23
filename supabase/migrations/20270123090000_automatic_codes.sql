create table if not exists public.code_counters (
  counter_key text primary key,
  next_value bigint not null default 1 check (next_value > 0),
  updated_at timestamptz not null default now()
);
alter table public.code_counters enable row level security;

create or replace function public.take_code(p_counter text, p_prefix text, p_width integer, p_table text, p_column text, p_project uuid default null)
returns text
language plpgsql
set search_path = ''
as $$
declare
  taken bigint;
  candidate text;
  clash boolean;
begin
  loop
    insert into public.code_counters (counter_key, next_value) values (p_counter, 2)
    on conflict (counter_key) do update set next_value = public.code_counters.next_value + 1, updated_at = now()
    returning next_value - 1 into taken;
    candidate := p_prefix || lpad(taken::text, p_width, '0');
    if p_project is null then
      execute format('select exists (select 1 from public.%I where %I = $1)', p_table, p_column) into clash using candidate;
    else
      execute format('select exists (select 1 from public.%I where project_id = $2 and %I = $1)', p_table, p_column) into clash using candidate, p_project;
    end if;
    if not clash then return candidate; end if;
  end loop;
end;
$$;

create or replace function public.assign_code()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  col text := tg_argv[0];
  prefix text := tg_argv[1];
  width integer := tg_argv[2]::integer;
  project uuid;
begin
  if coalesce(trim(to_jsonb(new) ->> col), '') <> '' then return new; end if;
  if tg_argv[3] = 'project' then project := new.project_id; end if;
  new := jsonb_populate_record(new, jsonb_build_object(col,
    public.take_code(tg_table_name || ':' || coalesce(project::text, 'company'), prefix, width, tg_table_name, col, project)));
  return new;
end;
$$;

create or replace function public.assign_document_number()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  col text := tg_argv[0];
  tag text := tg_argv[1];
  width integer := tg_argv[2]::integer;
  project_code text;
begin
  if coalesce(trim(to_jsonb(new) ->> col), '') <> '' then return new; end if;
  select code into project_code from public.projects where id = new.project_id;
  new := jsonb_populate_record(new, jsonb_build_object(col,
    public.take_code(tg_table_name || ':' || new.project_id::text, coalesce(project_code, 'PRJ') || '-' || tag || '-', width, tg_table_name, col, new.project_id)));
  return new;
end;
$$;

create or replace function public.next_document_number(p_project uuid, p_table text, p_column text, p_tag text, p_width integer)
returns text
language plpgsql
set search_path = ''
as $$
declare
  project_code text;
begin
  select code into project_code from public.projects where id = p_project;
  return public.take_code(p_table || ':' || p_project::text, coalesce(project_code, 'PRJ') || '-' || p_tag || '-', p_width, p_table, p_column, p_project);
end;
$$;

create or replace function public.assign_cost_code()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  parent_code text;
begin
  if coalesce(trim(new.code), '') <> '' then return new; end if;
  if new.parent_id is not null then
    select code into parent_code from public.cost_codes where id = new.parent_id;
  end if;
  new.code := public.take_code('cost_codes:' || coalesce(new.parent_id::text, 'top'),
    case when parent_code is null then '' else parent_code || '-' end, 2, 'cost_codes', 'code', null);
  return new;
end;
$$;

create or replace function public.assign_location_code()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  parent_code text;
  letter text := case new.type when 'site' then 'S' when 'building' then 'B' when 'level' then 'L' else 'Z' end;
begin
  if coalesce(trim(new.code), '') <> '' then return new; end if;
  if new.parent_id is not null then
    select code into parent_code from public.locations where id = new.parent_id and project_id = new.project_id;
  end if;
  new.code := public.take_code('locations:' || new.project_id::text || ':' || coalesce(new.parent_id::text, 'top') || ':' || letter,
    case when parent_code is null then '' else parent_code || '-' end || letter, 2, 'locations', 'code', new.project_id);
  return new;
end;
$$;

alter table public.projects add column if not exists code text;

create or replace function public.assign_project_code()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  cleaned text := upper(regexp_replace(coalesce(new.name, ''), '[^A-Za-z0-9 ]', ' ', 'g'));
  word text;
  base text := '';
  candidate text;
  n integer := 1;
begin
  if coalesce(trim(new.code), '') <> '' then return new; end if;
  foreach word in array regexp_split_to_array(trim(cleaned), '\s+') loop
    if word <> '' then base := base || left(word, 1); end if;
  end loop;
  if char_length(base) < 2 then base := left(replace(cleaned, ' ', ''), 3); end if;
  base := left(base, 4);
  if base = '' then base := 'PRJ'; end if;
  candidate := base;
  while exists (select 1 from public.projects where code = candidate and id <> new.id) loop
    n := n + 1;
    candidate := base || n::text;
  end loop;
  new.code := candidate;
  return new;
end;
$$;

drop trigger if exists projects_assign_code on public.projects;
create trigger projects_assign_code before insert or update of code on public.projects
  for each row execute function public.assign_project_code();

update public.projects set code = null where code is null;
alter table public.projects alter column code set not null;
create unique index if not exists projects_code_idx on public.projects (code);

alter table public.goods_receipts add column if not exists number text;
create unique index if not exists goods_receipts_project_number_idx on public.goods_receipts (project_id, number);

drop trigger if exists trades_assign_code on public.trades;
create trigger trades_assign_code before insert on public.trades
  for each row execute function public.assign_code('code', 'TR-', '3', 'company');
drop trigger if exists company_workers_assign_code on public.company_workers;
create trigger company_workers_assign_code before insert on public.company_workers
  for each row execute function public.assign_code('employee_no', 'EMP-', '4', 'company');
drop trigger if exists company_crews_assign_code on public.company_crews;
create trigger company_crews_assign_code before insert on public.company_crews
  for each row execute function public.assign_code('code', 'CR-', '3', 'company');
drop trigger if exists company_equipment_assign_code on public.company_equipment;
create trigger company_equipment_assign_code before insert on public.company_equipment
  for each row execute function public.assign_code('asset_tag', 'EQ-', '3', 'company');
drop trigger if exists materials_assign_code on public.materials;
create trigger materials_assign_code before insert on public.materials
  for each row execute function public.assign_code('code', 'MAT-', '4', 'company');
drop trigger if exists company_suppliers_assign_code on public.company_suppliers;
create trigger company_suppliers_assign_code before insert on public.company_suppliers
  for each row execute function public.assign_code('code', 'SUP-', '3', 'company');
drop trigger if exists subcontractors_assign_code on public.subcontractors;
create trigger subcontractors_assign_code before insert on public.subcontractors
  for each row execute function public.assign_code('code', 'SUB-', '3', 'company');
drop trigger if exists stores_assign_code on public.stores;
create trigger stores_assign_code before insert on public.stores
  for each row execute function public.assign_code('code', 'ST-', '2', 'project');
drop trigger if exists cost_codes_assign_code on public.cost_codes;
create trigger cost_codes_assign_code before insert on public.cost_codes
  for each row execute function public.assign_cost_code();
drop trigger if exists locations_assign_code on public.locations;
create trigger locations_assign_code before insert on public.locations
  for each row execute function public.assign_location_code();
drop trigger if exists purchase_orders_assign_number on public.purchase_orders;
create trigger purchase_orders_assign_number before insert on public.purchase_orders
  for each row execute function public.assign_document_number('po_number', 'PO', '4');
drop trigger if exists subcontracts_assign_number on public.subcontracts;
create trigger subcontracts_assign_number before insert on public.subcontracts
  for each row execute function public.assign_document_number('number', 'SC', '3');
drop trigger if exists goods_receipts_assign_number on public.goods_receipts;
create trigger goods_receipts_assign_number before insert on public.goods_receipts
  for each row execute function public.assign_document_number('number', 'GRN', '4');
