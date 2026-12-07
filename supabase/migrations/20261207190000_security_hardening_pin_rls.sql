-- =====================================================================
-- Security hardening (Phase 1)
--  * Hashed owner PINs in a private schema (no public read)
--  * Server-side PIN verification with per-user lockout + per-IP limit
--  * RLS: only the real owner (auth.uid()) can write their store data
--  * store_settings: private columns (email, username) hidden from public
--  * Storage: only signed-in users can upload images
-- =====================================================================

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to service_role;

-- ---------- 1. Hashed PIN storage ----------
create table if not exists private.owner_pins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  pin_hash text not null,
  failed_attempts int not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists private.pin_ip_attempts (
  ip text primary key,
  window_start timestamptz not null default now(),
  attempts int not null default 0
);

revoke all on all tables in schema private from public, anon, authenticated;
grant all on all tables in schema private to service_role;

-- Move existing plain-text PINs into hashed storage (old PIN keeps working)
do $$
begin
  if to_regclass('public.temp_pin_login') is not null then
    insert into private.owner_pins (user_id, pin_hash)
    select s.user_id, extensions.crypt(p.pin, extensions.gen_salt('bf', 10))
    from public.temp_pin_login p
    join public.store_settings s on s.id = p.store_id
    where s.user_id is not null and p.pin ~ '^\d{6}$'
    on conflict (user_id) do nothing;
  end if;
end $$;

-- ---------- 2. Helper: does the signed-in user own this store? ----------
create or replace function public.owns_store(p_store_ref text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_store_ref is not null and exists (
    select 1 from public.store_settings s
    where s.id = p_store_ref and s.user_id = (select auth.uid())
  );
$$;
revoke all on function public.owns_store(text) from public, anon;
grant execute on function public.owns_store(text) to authenticated;

-- ---------- 3. PIN functions ----------
-- Owner sets / changes own PIN (must be signed in)
create or replace function public.set_my_pin(p_new_pin text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;
  if p_new_pin is null or p_new_pin !~ '^\d{6}$' then
    raise exception 'PIN must be exactly 6 digits' using errcode = '22023';
  end if;
  if p_new_pin ~ '^(\d)\1{5}$' or p_new_pin in ('123456','654321','012345','543210','123123','112233') then
    raise exception 'PIN is too easy to guess' using errcode = '22023';
  end if;
  insert into private.owner_pins (user_id, pin_hash, failed_attempts, locked_until, updated_at)
  values (v_uid, extensions.crypt(p_new_pin, extensions.gen_salt('bf', 10)), 0, null, now())
  on conflict (user_id) do update
    set pin_hash = excluded.pin_hash,
        failed_attempts = 0,
        locked_until = null,
        updated_at = now();
end;
$$;
revoke all on function public.set_my_pin(text) from public, anon;
grant execute on function public.set_my_pin(text) to authenticated;

-- Does the signed-in owner already have a PIN?
create or replace function public.has_my_pin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from private.owner_pins where user_id = (select auth.uid()));
$$;
revoke all on function public.has_my_pin() from public, anon;
grant execute on function public.has_my_pin() to authenticated;

-- Server-only: verify identifier (email or 10-digit mobile) + PIN.
-- Called by the pin-login Edge Function with the service role key.
create or replace function public.pin_login_check(p_identifier text, p_pin text, p_ip text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ident text := lower(trim(coalesce(p_identifier, '')));
  v_digits text;
  v_uid uuid;
  v_email text;
  v_row private.owner_pins%rowtype;
  v_ip text := left(coalesce(nullif(trim(p_ip), ''), 'unknown'), 64);
  v_ip_row private.pin_ip_attempts%rowtype;
  v_count int;
begin
  -- Per-IP limit: 20 attempts / 15 minutes
  insert into private.pin_ip_attempts (ip, window_start, attempts)
  values (v_ip, now(), 0)
  on conflict (ip) do nothing;
  select * into v_ip_row from private.pin_ip_attempts where ip = v_ip for update;
  if v_ip_row.window_start < now() - interval '15 minutes' then
    update private.pin_ip_attempts set window_start = now(), attempts = 0 where ip = v_ip;
    v_ip_row.attempts := 0;
  end if;
  if v_ip_row.attempts >= 20 then
    return jsonb_build_object('status', 'rate_limited');
  end if;
  update private.pin_ip_attempts set attempts = attempts + 1 where ip = v_ip;

  if p_pin is null or p_pin !~ '^\d{6}$' or v_ident = '' then
    return jsonb_build_object('status', 'invalid');
  end if;

  if position('@' in v_ident) > 0 then
    select u.id, u.email into v_uid, v_email
    from auth.users u where lower(u.email) = v_ident limit 1;
  else
    v_digits := right(regexp_replace(v_ident, '\D', '', 'g'), 10);
    if length(v_digits) = 10 then
      select count(*) into v_count from public.store_settings s
      where right(regexp_replace(coalesce(s.mobile, ''), '\D', '', 'g'), 10) = v_digits
        and s.user_id is not null;
      if v_count = 1 then
        select u.id, u.email into v_uid, v_email
        from public.store_settings s join auth.users u on u.id = s.user_id
        where right(regexp_replace(coalesce(s.mobile, ''), '\D', '', 'g'), 10) = v_digits
        limit 1;
      end if;
    end if;
  end if;

  if v_uid is null then
    perform extensions.crypt(p_pin, extensions.gen_salt('bf', 10)); -- equalise timing
    return jsonb_build_object('status', 'invalid');
  end if;

  select * into v_row from private.owner_pins where user_id = v_uid for update;
  if not found then
    perform extensions.crypt(p_pin, extensions.gen_salt('bf', 10));
    return jsonb_build_object('status', 'invalid');
  end if;

  if v_row.locked_until is not null and v_row.locked_until > now() then
    return jsonb_build_object('status', 'locked', 'until', v_row.locked_until);
  end if;

  if extensions.crypt(p_pin, v_row.pin_hash) = v_row.pin_hash then
    update private.owner_pins set failed_attempts = 0, locked_until = null where user_id = v_uid;
    return jsonb_build_object('status', 'ok', 'user_id', v_uid, 'email', v_email);
  end if;

  if v_row.failed_attempts + 1 >= 5 then
    update private.owner_pins
      set failed_attempts = 0, locked_until = now() + interval '15 minutes'
      where user_id = v_uid;
    return jsonb_build_object('status', 'locked', 'until', now() + interval '15 minutes');
  end if;

  update private.owner_pins set failed_attempts = failed_attempts + 1 where user_id = v_uid;
  return jsonb_build_object('status', 'invalid', 'left', 5 - (v_row.failed_attempts + 1));
end;
$$;
revoke all on function public.pin_login_check(text, text, text) from public, anon, authenticated;
grant execute on function public.pin_login_check(text, text, text) to service_role;

-- Owner reads own full store row (incl. private columns)
create or replace function public.get_my_store()
returns setof public.store_settings
language sql
stable
security definer
set search_path = ''
as $$
  select * from public.store_settings where user_id = (select auth.uid()) limit 1;
$$;
revoke all on function public.get_my_store() from public, anon;
grant execute on function public.get_my_store() to authenticated;

-- ---------- 4. RLS: remove PIN-table based write access ----------
drop policy if exists "products_delete_own" on public.products;
drop policy if exists "products_insert_own" on public.products;
drop policy if exists "products_update_own" on public.products;
drop policy if exists "categories_delete_own" on public.categories;
drop policy if exists "categories_insert_own" on public.categories;
drop policy if exists "categories_update_own" on public.categories;
drop policy if exists "groups_delete_own" on public.groups;
drop policy if exists "groups_insert_own" on public.groups;
drop policy if exists "groups_update_own" on public.groups;
drop policy if exists "write_auth" on public.ledger_entries;
drop policy if exists "write_auth" on public.customers;
drop policy if exists "Users can update their own store" on public.store_settings;

do $$
declare t text;
begin
  foreach t in array array['products', 'categories', 'groups'] loop
    execute format($f$
      create policy "%1$s_owner_insert" on public.%1$I for insert to authenticated
      with check (user_id = (select auth.uid()) and (store_ref_id is null or public.owns_store(store_ref_id)))$f$, t);
    execute format($f$
      create policy "%1$s_owner_update" on public.%1$I for update to authenticated
      using (user_id = (select auth.uid()) or public.owns_store(store_ref_id))
      with check ((user_id = (select auth.uid()) or public.owns_store(store_ref_id))
                  and (store_ref_id is null or public.owns_store(store_ref_id)))$f$, t);
    execute format($f$
      create policy "%1$s_owner_delete" on public.%1$I for delete to authenticated
      using (user_id = (select auth.uid()) or public.owns_store(store_ref_id))$f$, t);
  end loop;

  foreach t in array array['ledger_entries', 'customers'] loop
    execute format($f$
      create policy "%1$s_owner_all" on public.%1$I for all to authenticated
      using (user_id = (select auth.uid()) or public.owns_store(store_ref_id))
      with check (user_id = (select auth.uid()) and (store_ref_id is null or public.owns_store(store_ref_id)))$f$, t);
  end loop;
end $$;

create policy "store_owner_update" on public.store_settings for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- ---------- 5. Table privileges: anon is read-only ----------
revoke insert, update, delete, truncate, trigger, references
  on public.products, public.categories, public.groups,
     public.ledger_entries, public.customers, public.store_settings
  from anon;
revoke truncate, trigger, references
  on public.products, public.categories, public.groups,
     public.ledger_entries, public.customers, public.store_settings
  from authenticated;

-- store_settings: hide private columns (email, username) from public reads
revoke select on public.store_settings from anon, authenticated;
grant select (id, store_name, owner_name, mobile, whatsapp, address, logo_url,
              owner_photo_url, banner_url, gold_rate_24k, silver_rate_kg, extra, updated_at)
  on public.store_settings to anon;
grant select (id, user_id, store_name, owner_name, mobile, whatsapp, address, logo_url,
              owner_photo_url, banner_url, gold_rate_24k, silver_rate_kg, extra, updated_at)
  on public.store_settings to authenticated;

-- One store per owner
create unique index if not exists store_settings_user_id_unique
  on public.store_settings (user_id) where user_id is not null;

-- ---------- 6. Drop the insecure plain-text PIN table ----------
drop table if exists public.temp_pin_login cascade;

-- ---------- 7. Storage: only signed-in users may upload ----------
drop policy if exists "img_write" on storage.objects;
create policy "img_write" on storage.objects for insert to authenticated
  with check (bucket_id = 'IMAGE');
