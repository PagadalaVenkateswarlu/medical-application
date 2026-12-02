create table if not exists public.store_profiles (
  owner_id uuid primary key references auth.users (id) on delete cascade,
  store_name text not null default 'My Store' check (char_length(store_name) between 1 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.workspace_data (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  collection text not null check (
    collection in ('medicines', 'sales', 'purchases', 'notes', 'notifications', 'online_orders')
  ),
  payload jsonb not null default '[]'::jsonb check (
    jsonb_typeof(payload) = 'array' and pg_column_size(payload) <= 10485760
  ),
  updated_at timestamptz not null default now(),
  primary key (owner_id, collection)
);

alter table public.store_profiles enable row level security;
alter table public.workspace_data enable row level security;

create policy "Owners can read their store profile"
  on public.store_profiles for select to authenticated
  using ((select auth.uid()) = owner_id and (select auth.jwt() ->> 'aal') = 'aal2');

create policy "Owners can update their store profile"
  on public.store_profiles for update to authenticated
  using ((select auth.uid()) = owner_id and (select auth.jwt() ->> 'aal') = 'aal2')
  with check ((select auth.uid()) = owner_id and (select auth.jwt() ->> 'aal') = 'aal2');

create policy "Owners can read their workspace data"
  on public.workspace_data for select to authenticated
  using ((select auth.uid()) = owner_id and (select auth.jwt() ->> 'aal') = 'aal2');

create policy "Owners can insert their workspace data"
  on public.workspace_data for insert to authenticated
  with check ((select auth.uid()) = owner_id and (select auth.jwt() ->> 'aal') = 'aal2');

create policy "Owners can update their workspace data"
  on public.workspace_data for update to authenticated
  using ((select auth.uid()) = owner_id and (select auth.jwt() ->> 'aal') = 'aal2')
  with check ((select auth.uid()) = owner_id and (select auth.jwt() ->> 'aal') = 'aal2');

create policy "Owners can delete their workspace data"
  on public.workspace_data for delete to authenticated
  using ((select auth.uid()) = owner_id and (select auth.jwt() ->> 'aal') = 'aal2');

grant select, update on public.store_profiles to authenticated;
grant select, insert, update, delete on public.workspace_data to authenticated;

create or replace function public.record_store_transaction(
  p_record jsonb,
  p_collection text,
  p_medicine_id text,
  p_quantity integer
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  current_medicines jsonb;
  next_medicines jsonb;
  current_stock integer;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_collection not in ('sales', 'purchases')
      or p_quantity is null or p_quantity < 1 or p_quantity > 100000
      or jsonb_typeof(p_record) <> 'object'
      or p_record ->> 'medicineId' is distinct from p_medicine_id
      or p_record ->> 'quantity' is distinct from p_quantity::text
      or p_record ->> 'unitPrice' is null
      or p_record ->> 'amount' is null
      or pg_column_size(p_record) > 65536 then
    raise exception 'Invalid transaction data' using errcode = '22023';
  end if;

  if (p_record ->> 'unitPrice')::numeric < 0
      or (p_record ->> 'amount')::numeric <> round(p_quantity * (p_record ->> 'unitPrice')::numeric, 2) then
    raise exception 'Invalid transaction totals' using errcode = '22023';
  end if;

  select payload into current_medicines
  from public.workspace_data
  where owner_id = auth.uid() and collection = 'medicines'
  for update;

  if not found then
    raise exception 'Medicine inventory was not found' using errcode = 'P0002';
  end if;

  select coalesce((entry.medicine ->> 'stock')::integer, 0)
    into current_stock
  from jsonb_array_elements(current_medicines) with ordinality as entry(medicine, position)
  where entry.medicine ->> 'id' = p_medicine_id;

  if not found then
    raise exception 'Medicine was not found' using errcode = 'P0002';
  end if;

  if p_collection = 'sales' and current_stock < p_quantity then
    raise exception 'Insufficient stock' using errcode = '22023';
  end if;

  select coalesce(jsonb_agg(
    case when entry.medicine ->> 'id' = p_medicine_id then
      jsonb_set(
        jsonb_set(
          entry.medicine,
          '{stock}',
          to_jsonb(current_stock + case when p_collection = 'purchases' then p_quantity else -p_quantity end)
        ),
        '{sales}',
        to_jsonb(coalesce((entry.medicine ->> 'sales')::integer, 0) + case when p_collection = 'sales' then p_quantity else 0 end)
      )
    else entry.medicine end
    order by entry.position
  ), '[]'::jsonb)
  into next_medicines
  from jsonb_array_elements(current_medicines) with ordinality as entry(medicine, position);

  update public.workspace_data
  set payload = next_medicines, updated_at = now()
  where owner_id = auth.uid() and collection = 'medicines';

  insert into public.workspace_data (owner_id, collection, payload)
  values (auth.uid(), p_collection, jsonb_build_array(p_record))
  on conflict (owner_id, collection) do update
  set payload = jsonb_build_array(p_record) || public.workspace_data.payload,
      updated_at = now();
end;
$$;

revoke all on function public.record_store_transaction(jsonb, text, text, integer) from public, anon;
grant execute on function public.record_store_transaction(jsonb, text, text, integer) to authenticated;

create or replace function public.create_store_profile_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.store_profiles (owner_id, store_name)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'store_name'), ''), 'My Store')
  );
  return new;
end;
$$;

revoke all on function public.create_store_profile_for_new_user() from public, anon, authenticated;

drop trigger if exists create_store_profile_after_signup on auth.users;
create trigger create_store_profile_after_signup
  after insert on auth.users
  for each row execute function public.create_store_profile_for_new_user();
