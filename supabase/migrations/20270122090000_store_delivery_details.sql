alter table public.project_settings
  add column if not exists delivery_address text not null default '' check (char_length(delivery_address) <= 500),
  add column if not exists delivery_hours text not null default '' check (char_length(delivery_hours) <= 200),
  add column if not exists site_contact_name text not null default '' check (char_length(site_contact_name) <= 200),
  add column if not exists site_contact_phone text not null default '' check (char_length(site_contact_phone) <= 50);

alter table public.stores
  add column if not exists keeper_user_id uuid references public.users (id) on delete set null,
  add column if not exists location_id uuid,
  add column if not exists contact_phone text check (char_length(contact_phone) <= 50),
  add column if not exists delivery_address text check (char_length(delivery_address) <= 500);

alter table public.stores drop constraint if exists stores_project_location_fk;
alter table public.stores
  add constraint stores_project_location_fk foreign key (project_id, location_id) references public.locations (project_id, id) on delete restrict;

alter table public.purchase_orders
  add column if not exists deliver_to_store_id uuid;

alter table public.purchase_orders drop constraint if exists purchase_orders_deliver_to_store_fk;
alter table public.purchase_orders
  add constraint purchase_orders_deliver_to_store_fk foreign key (project_id, deliver_to_store_id) references public.stores (project_id, id) on delete restrict;
