create table if not exists public.store_privacy_settings (
  owner_id uuid primary key references auth.users (id) on delete cascade,
  customer_retention_months integer not null default 24
    check (customer_retention_months between 1 and 120),
  transaction_retention_months integer
    check (transaction_retention_months between 1 and 1200),
  privacy_contact_email text
    check (
      privacy_contact_email is null
      or (
        char_length(privacy_contact_email) <= 254
        and privacy_contact_email ~* '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
      )
    ),
  updated_at timestamptz not null default now()
);

create table if not exists public.audit_events (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users (id) on delete cascade,
  actor_id uuid,
  event_type text not null,
  collection text,
  record_count integer,
  verification_method text,
  created_at timestamptz not null default now()
);

create index if not exists audit_events_owner_created_at_idx
  on public.audit_events (owner_id, created_at desc);

create table if not exists public.privacy_request_log (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  request_type text not null check (request_type in ('customer_erasure')),
  verification_method text not null
    check (verification_method in ('in_person', 'callback_to_on_file', 'other')),
  records_anonymized integer not null default 0 check (records_anonymized >= 0),
  completed_at timestamptz not null default now()
);

alter table public.store_privacy_settings enable row level security;
alter table public.audit_events enable row level security;
alter table public.privacy_request_log enable row level security;

create policy "Owners can read privacy settings"
  on public.store_privacy_settings for select to authenticated
  using ((select auth.uid()) = owner_id and (select auth.jwt() ->> 'aal') = 'aal2');

create policy "Owners can create privacy settings"
  on public.store_privacy_settings for insert to authenticated
  with check ((select auth.uid()) = owner_id and (select auth.jwt() ->> 'aal') = 'aal2');

create policy "Owners can update privacy settings"
  on public.store_privacy_settings for update to authenticated
  using ((select auth.uid()) = owner_id and (select auth.jwt() ->> 'aal') = 'aal2')
  with check ((select auth.uid()) = owner_id and (select auth.jwt() ->> 'aal') = 'aal2');

create policy "Owners can read audit events"
  on public.audit_events for select to authenticated
  using ((select auth.uid()) = owner_id and (select auth.jwt() ->> 'aal') = 'aal2');

create policy "Owners can read privacy request history"
  on public.privacy_request_log for select to authenticated
  using ((select auth.uid()) = owner_id and (select auth.jwt() ->> 'aal') = 'aal2');

grant select, insert, update on public.store_privacy_settings to authenticated;
grant select on public.audit_events, public.privacy_request_log to authenticated;

drop policy if exists "Owners can read their workspace data" on public.workspace_data;
create policy "Owners can read non-sales workspace data"
  on public.workspace_data for select to authenticated
  using (
    (select auth.uid()) = owner_id
    and (select auth.jwt() ->> 'aal') = 'aal2'
    and collection <> 'sales'
  );

insert into public.store_privacy_settings (owner_id)
select owner_id from public.store_profiles
on conflict (owner_id) do nothing;

create or replace function public.audit_store_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  affected_owner uuid;
  affected_collection text;
begin
  if tg_op = 'DELETE' then
    affected_owner := old.owner_id;
    if tg_table_name = 'workspace_data' then
      affected_collection := old.collection;
    end if;
  else
    if tg_op = 'UPDATE' then
      if tg_table_name = 'workspace_data' and new.payload is not distinct from old.payload then
        return new;
      end if;
      if tg_table_name <> 'workspace_data'
          and to_jsonb(new) - 'updated_at' is not distinct from to_jsonb(old) - 'updated_at' then
        return new;
      end if;
    end if;
    affected_owner := new.owner_id;
    if tg_table_name = 'workspace_data' then
      affected_collection := new.collection;
    end if;
  end if;

  if exists (select 1 from auth.users where id = affected_owner) then
    insert into public.audit_events (owner_id, actor_id, event_type, collection)
    values (
      affected_owner,
      auth.uid(),
      tg_table_name || '.' || lower(tg_op),
      affected_collection
    );
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function public.audit_store_change() from public, anon, authenticated;

drop trigger if exists audit_workspace_data_change on public.workspace_data;
create trigger audit_workspace_data_change
  after insert or update or delete on public.workspace_data
  for each row execute function public.audit_store_change();

drop trigger if exists audit_store_profile_change on public.store_profiles;
create trigger audit_store_profile_change
  after insert or update or delete on public.store_profiles
  for each row execute function public.audit_store_change();

drop trigger if exists audit_privacy_settings_change on public.store_privacy_settings;
create trigger audit_privacy_settings_change
  after insert or update or delete on public.store_privacy_settings
  for each row execute function public.audit_store_change();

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
  insert into public.store_privacy_settings (owner_id)
  values (new.id);
  return new;
end;
$$;

revoke all on function public.create_store_profile_for_new_user() from public, anon, authenticated;

create or replace function public.record_store_transaction(
  p_record jsonb,
  p_collection text,
  p_medicine_id text,
  p_quantity integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_medicines jsonb;
  next_medicines jsonb;
  stored_record jsonb := p_record;
  current_stock integer;
  privacy_contact_email text;
begin
  if auth.uid() is null or (select auth.jwt() ->> 'aal') is distinct from 'aal2' then
    raise exception 'A verified multi-factor session is required' using errcode = '42501';
  end if;
  if p_collection is null or p_collection not in ('sales', 'purchases')
      or p_quantity is null or p_quantity < 1 or p_quantity > 100000
      or jsonb_typeof(p_record) <> 'object'
      or p_record ->> 'medicineId' is distinct from p_medicine_id
      or p_record ->> 'quantity' is distinct from p_quantity::text
      or p_record ->> 'unitPrice' is null
      or p_record ->> 'amount' is null
      or char_length(coalesce(p_record ->> 'customer', '')) > 100
      or char_length(coalesce(p_record ->> 'phone', '')) > 32
      or p_record ?| array[
        'email', 'customerEmail', 'customerPhone', 'address', 'dateOfBirth',
        'patient', 'diagnosis', 'prescription', 'clinicalNotes'
      ]
      or pg_column_size(p_record) > 65536 then
    raise exception 'Invalid transaction data' using errcode = '22023';
  end if;

  if (p_record ->> 'unitPrice')::numeric < 0
      or (p_record ->> 'amount')::numeric <> round(p_quantity * (p_record ->> 'unitPrice')::numeric, 2) then
    raise exception 'Invalid transaction totals' using errcode = '22023';
  end if;

  if p_collection = 'sales'
      and (nullif(trim(p_record ->> 'customer'), '') is not null
        or nullif(trim(p_record ->> 'phone'), '') is not null)
      then
    select settings.privacy_contact_email into privacy_contact_email
    from public.store_privacy_settings as settings
    where settings.owner_id = auth.uid();
    if privacy_contact_email is null
        or privacy_contact_email !~* '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$' then
      raise exception 'A configured privacy contact is required before saving customer details'
        using errcode = '22023';
    end if;
    if p_record ->> 'customerConsent' is distinct from 'true' then
      raise exception 'Explicit customer consent is required before saving customer details'
        using errcode = '22023';
    end if;
  end if;

  stored_record := p_record || jsonb_build_object('createdAt', now());

  if p_collection = 'sales'
      and (nullif(trim(p_record ->> 'customer'), '') is not null
        or nullif(trim(p_record ->> 'phone'), '') is not null) then
    stored_record := stored_record || jsonb_build_object(
      'customerConsent', true,
      'customerConsentAt', now(),
      'customerConsentNoticeVersion', '2026-11-06-v1'
    );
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
  values (auth.uid(), p_collection, jsonb_build_array(stored_record))
  on conflict (owner_id, collection) do update
  set payload = jsonb_build_array(stored_record) || public.workspace_data.payload,
      updated_at = now();
end;
$$;

revoke all on function public.record_store_transaction(jsonb, text, text, integer) from public, anon;
grant execute on function public.record_store_transaction(jsonb, text, text, integer) to authenticated;

create or replace function public.read_store_sales()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  sales_payload jsonb;
begin
  if auth.uid() is null or (select auth.jwt() ->> 'aal') is distinct from 'aal2' then
    raise exception 'A verified multi-factor session is required' using errcode = '42501';
  end if;

  select payload into sales_payload
  from public.workspace_data
  where owner_id = auth.uid() and collection = 'sales';

  insert into public.audit_events (owner_id, actor_id, event_type, collection, record_count)
  values (
    auth.uid(),
    auth.uid(),
    'privacy.customer_sales.read',
    'sales',
    jsonb_array_length(coalesce(sales_payload, '[]'::jsonb))
  );
  return coalesce(sales_payload, '[]'::jsonb);
end;
$$;

revoke all on function public.read_store_sales() from public, anon;
grant execute on function public.read_store_sales() to authenticated;

drop policy if exists "Owners can insert their workspace data" on public.workspace_data;
create policy "Owners can insert non-sales workspace data"
  on public.workspace_data for insert to authenticated
  with check (
    (select auth.uid()) = owner_id
    and (select auth.jwt() ->> 'aal') = 'aal2'
    and collection <> 'sales'
  );

drop policy if exists "Owners can update their workspace data" on public.workspace_data;
create policy "Owners can update non-sales workspace data"
  on public.workspace_data for update to authenticated
  using (
    (select auth.uid()) = owner_id
    and (select auth.jwt() ->> 'aal') = 'aal2'
    and collection <> 'sales'
  )
  with check (
    (select auth.uid()) = owner_id
    and (select auth.jwt() ->> 'aal') = 'aal2'
    and collection <> 'sales'
  );

drop policy if exists "Owners can delete their workspace data" on public.workspace_data;
create policy "Owners can delete non-sales workspace data"
  on public.workspace_data for delete to authenticated
  using (
    (select auth.uid()) = owner_id
    and (select auth.jwt() ->> 'aal') = 'aal2'
    and collection <> 'sales'
  );

create or replace function public.enforce_customer_consent()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.collection <> 'sales' and exists (
    select 1
    from jsonb_array_elements(new.payload) as entry(record)
    where entry.record ?| array[
      'customer', 'phone', 'email', 'customerEmail', 'customerPhone', 'address',
      'dateOfBirth', 'patient', 'diagnosis', 'prescription', 'clinicalNotes'
    ]
  ) then
    raise exception 'Customer or health details must not be stored in this collection'
      using errcode = '42501';
  end if;

  if new.collection = 'sales' and exists (
    select 1
    from jsonb_array_elements(new.payload) as entry(record)
    where entry.record ?| array[
      'email', 'customerEmail', 'customerPhone', 'address', 'dateOfBirth',
      'patient', 'diagnosis', 'prescription', 'clinicalNotes'
    ]
  ) then
    raise exception 'Health details and unsupported customer identifiers cannot be stored with sales'
      using errcode = '42501';
  end if;

  if new.collection = 'sales' and exists (
    select 1
    from jsonb_array_elements(new.payload) as entry(record)
    where (
      nullif(trim(entry.record ->> 'customer'), '') is not null
      or nullif(trim(entry.record ->> 'phone'), '') is not null
    ) and (
      entry.record ->> 'customerConsent' is distinct from 'true'
      or entry.record ->> 'customerConsentAt' is null
      or entry.record ->> 'customerConsentNoticeVersion' is distinct from '2026-11-06-v1'
    )
  ) then
    raise exception 'Customer details require explicit consent metadata'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_customer_consent() from public, anon, authenticated;

update public.workspace_data as wd
set payload = coalesce((
  select jsonb_agg(
    case when (
      nullif(trim(entry.record ->> 'customer'), '') is not null
      or nullif(trim(entry.record ->> 'phone'), '') is not null
    ) and (
      entry.record ->> 'customerConsent' is distinct from 'true'
      or entry.record ->> 'customerConsentAt' is null
      or entry.record ->> 'customerConsentNoticeVersion' is distinct from '2026-11-06-v1'
    )
      then entry.record - 'customer' - 'phone' - 'customerConsent'
        - 'customerConsentAt' - 'customerConsentNoticeVersion'
      else entry.record
    end order by entry.position
  )
  from jsonb_array_elements(wd.payload) with ordinality as entry(record, position)
), '[]'::jsonb),
updated_at = now()
where wd.collection = 'sales'
  and exists (
    select 1
    from jsonb_array_elements(wd.payload) as entry(record)
    where (
      nullif(trim(entry.record ->> 'customer'), '') is not null
      or nullif(trim(entry.record ->> 'phone'), '') is not null
    ) and (
      entry.record ->> 'customerConsent' is distinct from 'true'
      or entry.record ->> 'customerConsentAt' is null
      or entry.record ->> 'customerConsentNoticeVersion' is distinct from '2026-11-06-v1'
    )
  );

update public.workspace_data as wd
set payload = coalesce((
  select jsonb_agg(
    entry.record - array[
      'email', 'customerEmail', 'customerPhone', 'address', 'dateOfBirth',
      'patient', 'diagnosis', 'prescription', 'clinicalNotes'
    ]::text[]
    order by entry.position
  )
  from jsonb_array_elements(wd.payload) with ordinality as entry(record, position)
), '[]'::jsonb),
updated_at = now()
where wd.collection = 'sales'
  and exists (
    select 1
    from jsonb_array_elements(wd.payload) as entry(record)
    where entry.record ?| array[
      'email', 'customerEmail', 'customerPhone', 'address', 'dateOfBirth',
      'patient', 'diagnosis', 'prescription', 'clinicalNotes'
    ]
  );

update public.workspace_data as wd
set payload = coalesce((
  select jsonb_agg(
    entry.record - array[
      'customer', 'phone', 'email', 'customerEmail', 'customerPhone', 'address',
      'dateOfBirth', 'patient', 'diagnosis', 'prescription', 'clinicalNotes'
    ]::text[]
    order by entry.position
  )
  from jsonb_array_elements(wd.payload) with ordinality as entry(record, position)
), '[]'::jsonb),
updated_at = now()
where wd.collection <> 'sales'
  and exists (
    select 1
    from jsonb_array_elements(wd.payload) as entry(record)
    where entry.record ?| array[
      'customer', 'phone', 'email', 'customerEmail', 'customerPhone', 'address',
      'dateOfBirth', 'patient', 'diagnosis', 'prescription', 'clinicalNotes'
    ]
  );

drop trigger if exists enforce_customer_consent_before_write on public.workspace_data;
create trigger enforce_customer_consent_before_write
  before insert or update on public.workspace_data
  for each row execute function public.enforce_customer_consent();

create or replace function public.erase_customer_data(
  p_customer_name text,
  p_customer_phone text,
  p_verification_method text,
  p_identity_verified boolean
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  normalized_phone text;
  normalized_name text;
  current_sales jsonb;
  next_sales jsonb;
  affected_count integer;
begin
  if auth.uid() is null or (select auth.jwt() ->> 'aal') is distinct from 'aal2' then
    raise exception 'A verified multi-factor session is required' using errcode = '42501';
  end if;
  if p_identity_verified is distinct from true then
    raise exception 'Verify the request using the store procedure before completing erasure'
      using errcode = '22023';
  end if;
  if p_verification_method is null
      or p_verification_method not in ('in_person', 'callback_to_on_file', 'other') then
    raise exception 'Choose a supported verification method' using errcode = '22023';
  end if;
  if char_length(coalesce(p_customer_name, '')) > 100
      or char_length(coalesce(p_customer_phone, '')) > 32 then
    raise exception 'Customer name or phone is too long' using errcode = '22023';
  end if;
  normalized_phone := regexp_replace(coalesce(p_customer_phone, ''), '[^0-9]', '', 'g');
  normalized_name := lower(trim(coalesce(p_customer_name, '')));
  if normalized_phone = '' and normalized_name = '' then
    raise exception 'Enter the customer name or phone used on the sale' using errcode = '22023';
  end if;
  if normalized_phone <> '' and char_length(normalized_phone) not between 8 and 15 then
    raise exception 'Enter a valid phone number' using errcode = '22023';
  end if;
  select payload into current_sales
  from public.workspace_data
  where owner_id = auth.uid() and collection = 'sales'
  for update;

  if found then
    select coalesce(jsonb_agg(
      case when (
        (normalized_phone <> '' and regexp_replace(coalesce(sale.record ->> 'phone', ''), '[^0-9]', '', 'g') = normalized_phone)
        or (normalized_phone = '' and lower(trim(coalesce(sale.record ->> 'customer', ''))) = normalized_name)
      ) and (sale.record ? 'customer' or sale.record ? 'phone')
        then sale.record - 'customer' - 'phone' - 'customerConsent'
          - 'customerConsentAt' - 'customerConsentNoticeVersion'
          || jsonb_build_object('customerDataAnonymizedAt', now())
        else sale.record
      end order by sale.position
    ), '[]'::jsonb),
    count(*) filter (where (
      (normalized_phone <> '' and regexp_replace(coalesce(sale.record ->> 'phone', ''), '[^0-9]', '', 'g') = normalized_phone)
      or (normalized_phone = '' and lower(trim(coalesce(sale.record ->> 'customer', ''))) = normalized_name)
    ) and (sale.record ? 'customer' or sale.record ? 'phone'))
    into next_sales, affected_count
    from jsonb_array_elements(current_sales) with ordinality as sale(record, position);

    if affected_count > 0 then
      update public.workspace_data
      set payload = next_sales, updated_at = now()
      where owner_id = auth.uid() and collection = 'sales';
    end if;
  else
    affected_count := 0;
  end if;

  insert into public.privacy_request_log (owner_id, request_type, verification_method, records_anonymized)
  values (auth.uid(), 'customer_erasure', p_verification_method, affected_count);

  insert into public.audit_events (owner_id, actor_id, event_type, collection)
  values (auth.uid(), auth.uid(), 'privacy.customer_erasure_completed', 'sales');

  return affected_count;
end;
$$;

revoke all on function public.erase_customer_data(text, text, text, boolean) from public, anon;
grant execute on function public.erase_customer_data(text, text, text, boolean) to authenticated;

create or replace function public.run_privacy_retention()
returns table (owners_processed integer, customer_records_anonymized integer, transactions_deleted integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  sales_row record;
  transaction_row record;
  next_payload jsonb;
  changed_count integer;
  owners_count integer := 0;
  anonymized_count integer := 0;
  deleted_count integer := 0;
begin
  for sales_row in
    select wd.owner_id, wd.payload,
      coalesce(settings.customer_retention_months, 24) as customer_retention_months
    from public.workspace_data as wd
    left join public.store_privacy_settings as settings on settings.owner_id = wd.owner_id
    where wd.collection = 'sales'
    for update of wd skip locked
  loop
    owners_count := owners_count + 1;
    select coalesce(jsonb_agg(
      case when activity.has_identity
        and activity.last_activity is not null
        and activity.last_activity < now() - make_interval(months => sales_row.customer_retention_months)
        and (activity.record ? 'customer' or activity.record ? 'phone')
        then (activity.record - 'customer' - 'phone' - 'customerConsent'
          - 'customerConsentAt' - 'customerConsentNoticeVersion')
          || jsonb_build_object('customerDataAnonymizedAt', now())
        else activity.record
      end order by activity.position
    ), '[]'::jsonb),
    count(*) filter (where activity.has_identity
      and activity.last_activity is not null
      and activity.last_activity < now() - make_interval(months => sales_row.customer_retention_months)
      and (activity.record ? 'customer' or activity.record ? 'phone'))
    into next_payload, changed_count
    from (
      select entry.record, entry.position, entry.has_identity,
        (
          select max(case
            when candidate.record ->> 'createdAt' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T'
              then (candidate.record ->> 'createdAt')::timestamptz
            else null
          end)
          from jsonb_array_elements(sales_row.payload) as candidate(record)
          where (
            entry.phone_key <> ''
            and regexp_replace(coalesce(candidate.record ->> 'phone', ''), '[^0-9]', '', 'g') = entry.phone_key
          ) or (
            entry.name_key <> ''
            and lower(trim(coalesce(candidate.record ->> 'customer', ''))) = entry.name_key
          )
        ) as last_activity
      from (
        select sale.record,
          sale.position,
          regexp_replace(coalesce(sale.record ->> 'phone', ''), '[^0-9]', '', 'g') as phone_key,
          lower(trim(coalesce(sale.record ->> 'customer', ''))) as name_key,
          (
            nullif(trim(sale.record ->> 'customer'), '') is not null
            or regexp_replace(coalesce(sale.record ->> 'phone', ''), '[^0-9]', '', 'g') <> ''
          ) as has_identity
        from jsonb_array_elements(sales_row.payload) with ordinality as sale(record, position)
      ) as entry
    ) as activity;

    if changed_count > 0 and next_payload is distinct from sales_row.payload then
      update public.workspace_data
      set payload = next_payload, updated_at = now()
      where owner_id = sales_row.owner_id and collection = 'sales';
      anonymized_count := anonymized_count + changed_count;
    end if;
  end loop;

  for transaction_row in
    select wd.owner_id, wd.collection, wd.payload, settings.transaction_retention_months
    from public.workspace_data as wd
    join public.store_privacy_settings as settings on settings.owner_id = wd.owner_id
    where wd.collection in ('sales', 'purchases')
      and settings.transaction_retention_months is not null
    for update of wd skip locked
  loop
    select coalesce(jsonb_agg(entry.record order by entry.position), '[]'::jsonb),
      count(*) filter (where
        entry.record ->> 'createdAt' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T'
        and (entry.record ->> 'createdAt')::timestamptz
          < now() - make_interval(months => transaction_row.transaction_retention_months))
    into next_payload, changed_count
    from (
      select record, position
      from jsonb_array_elements(transaction_row.payload) with ordinality as item(record, position)
      where not (
        record ->> 'createdAt' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T'
        and (record ->> 'createdAt')::timestamptz
          < now() - make_interval(months => transaction_row.transaction_retention_months)
      )
    ) as entry;

    if changed_count > 0 then
      update public.workspace_data
      set payload = next_payload, updated_at = now()
      where owner_id = transaction_row.owner_id and collection = transaction_row.collection;
      deleted_count := deleted_count + changed_count;
    end if;
  end loop;

  return query select owners_count, anonymized_count, deleted_count;
end;
$$;

revoke all on function public.run_privacy_retention() from public, anon, authenticated;
grant execute on function public.run_privacy_retention() to service_role;

create or replace function public.export_store_data()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  store_profile jsonb;
  privacy_settings jsonb;
  collections jsonb;
  audit_history jsonb;
  request_history jsonb;
  account_email text;
  records_exported integer;
begin
  if auth.uid() is null or (select auth.jwt() ->> 'aal') is distinct from 'aal2' then
    raise exception 'A verified multi-factor session is required' using errcode = '42501';
  end if;

  select to_jsonb(profile) into store_profile
  from public.store_profiles as profile
  where profile.owner_id = auth.uid();
  select to_jsonb(settings) into privacy_settings
  from public.store_privacy_settings as settings
  where settings.owner_id = auth.uid();
  select coalesce(jsonb_object_agg(data.collection, data.payload), '{}'::jsonb),
    coalesce(sum(jsonb_array_length(data.payload)), 0)::integer
    into collections, records_exported
  from public.workspace_data as data
  where data.owner_id = auth.uid();
  select account.email into account_email
  from auth.users as account
  where account.id = auth.uid();

  insert into public.audit_events (owner_id, actor_id, event_type, collection, record_count)
  values (auth.uid(), auth.uid(), 'privacy.store_export.created', 'workspace_data', records_exported);

  select coalesce(jsonb_agg(to_jsonb(event) order by event.created_at desc), '[]'::jsonb)
    into audit_history
  from public.audit_events as event
  where event.owner_id = auth.uid();
  select coalesce(jsonb_agg(to_jsonb(request) order by request.completed_at desc), '[]'::jsonb)
    into request_history
  from public.privacy_request_log as request
  where request.owner_id = auth.uid();

  return jsonb_build_object(
    'exportedAt', now(),
    'store', coalesce(store_profile, '{}'::jsonb)
      || jsonb_build_object('account_email', account_email),
    'privacy', jsonb_build_object(
      'settings', coalesce(privacy_settings, '{}'::jsonb),
      'auditEvents', audit_history,
      'requests', request_history
    ),
    'data', collections
  );
end;
$$;

revoke all on function public.export_store_data() from public, anon;
grant execute on function public.export_store_data() to authenticated;

create or replace function public.export_customer_sales(
  p_customer_name text,
  p_customer_phone text,
  p_verification_method text,
  p_identity_verified boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  normalized_phone text;
  normalized_name text;
  sales_payload jsonb;
  matched_sales jsonb;
  matched_count integer;
begin
  if auth.uid() is null or (select auth.jwt() ->> 'aal') is distinct from 'aal2' then
    raise exception 'A verified multi-factor session is required' using errcode = '42501';
  end if;
  if p_identity_verified is distinct from true
      or p_verification_method is null
      or p_verification_method not in ('in_person', 'callback_to_on_file', 'other') then
    raise exception 'Verify the request using the store procedure before exporting customer data'
      using errcode = '22023';
  end if;
  if char_length(coalesce(p_customer_name, '')) > 100
      or char_length(coalesce(p_customer_phone, '')) > 32 then
    raise exception 'Customer name or phone is too long' using errcode = '22023';
  end if;
  normalized_phone := regexp_replace(coalesce(p_customer_phone, ''), '[^0-9]', '', 'g');
  normalized_name := lower(trim(coalesce(p_customer_name, '')));
  if normalized_phone = '' and normalized_name = '' then
    raise exception 'Enter the customer name or phone used on the sale' using errcode = '22023';
  end if;
  if normalized_phone <> '' and char_length(normalized_phone) not between 8 and 15 then
    raise exception 'Enter a valid phone number' using errcode = '22023';
  end if;
  select payload into sales_payload
  from public.workspace_data
  where owner_id = auth.uid() and collection = 'sales';

  select coalesce(jsonb_agg(entry.record order by entry.position), '[]'::jsonb),
    count(*)::integer
  into matched_sales, matched_count
  from jsonb_array_elements(coalesce(sales_payload, '[]'::jsonb))
    with ordinality as entry(record, position)
  where (
    (normalized_phone <> '' and regexp_replace(coalesce(entry.record ->> 'phone', ''), '[^0-9]', '', 'g') = normalized_phone)
    or (normalized_phone = '' and lower(trim(coalesce(entry.record ->> 'customer', ''))) = normalized_name)
  );

  insert into public.audit_events (owner_id, actor_id, event_type, collection, record_count, verification_method)
  values (auth.uid(), auth.uid(), 'privacy.customer_export.created', 'sales', matched_count, p_verification_method);

  return matched_sales;
end;
$$;

revoke all on function public.export_customer_sales(text, text, text, boolean) from public, anon;
grant execute on function public.export_customer_sales(text, text, text, boolean) to authenticated;

update public.workspace_data as wd
set payload = coalesce((
  select jsonb_agg(
    case when notification.item ->> 'kind' = 'sale'
      then jsonb_set(notification.item, '{detail}', to_jsonb('A sale was recorded.'::text), true)
      else notification.item
    end order by notification.position
  )
  from jsonb_array_elements(wd.payload) with ordinality as notification(item, position)
), '[]'::jsonb),
updated_at = now()
where wd.collection = 'notifications'
  and exists (
    select 1
    from jsonb_array_elements(wd.payload) as notification(item)
    where notification.item ->> 'kind' = 'sale'
  );

update public.workspace_data as wd
set payload = coalesce((
  select jsonb_agg(entry.record - 'reason' order by entry.position)
  from jsonb_array_elements(wd.payload) with ordinality as entry(record, position)
), '[]'::jsonb),
updated_at = now()
where wd.collection = 'notes'
  and exists (
    select 1
    from jsonb_array_elements(wd.payload) as entry(record)
    where entry.record ? 'reason'
  );
