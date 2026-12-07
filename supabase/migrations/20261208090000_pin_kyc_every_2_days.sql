-- Email KYC every 2 days for PIN login.
-- * Owner logs in with PIN. If the last email-OTP verification is older than
--   2 days, PIN login is refused with status 'reverify' and the app asks for
--   an email OTP first.
-- * Only a fresh OTP session (not a session created by PIN login) can mark the
--   email as verified.

create table if not exists private.owner_kyc (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email_verified_at timestamptz not null default now()
);

create table if not exists private.pin_sessions (
  session_id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- Existing PIN owners start as verified now (they verified by OTP before).
insert into private.owner_kyc (user_id)
select user_id from private.owner_pins
on conflict (user_id) do nothing;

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
  v_verified timestamptz;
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
    select k.email_verified_at into v_verified from private.owner_kyc k where k.user_id = v_uid;
    if v_verified is null or v_verified < now() - interval '2 days' then
      -- Correct PIN, but email KYC is due: the PIN holder must verify by email OTP.
      return jsonb_build_object('status', 'reverify', 'email', v_email);
    end if;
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

-- Called by the pin-login edge function: remembers which sessions came from a PIN.
create or replace function public.register_pin_session(p_session_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into private.pin_sessions (session_id, user_id)
  values (p_session_id, p_user_id)
  on conflict (session_id) do nothing;
  delete from private.pin_sessions where created_at < now() - interval '90 days';
end;
$$;
revoke all on function public.register_pin_session(uuid, uuid) from public, anon, authenticated;
grant execute on function public.register_pin_session(uuid, uuid) to service_role;

-- Called by the app right after an email-OTP login. Only a fresh OTP session
-- (created in the last 15 minutes, not by PIN login) can mark the email verified.
create or replace function public.mark_email_verified()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_sid uuid;
  v_created timestamptz;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  begin
    v_sid := nullif(auth.jwt() ->> 'session_id', '')::uuid;
  exception when others then
    v_sid := null;
  end;
  if v_sid is null or exists (select 1 from private.pin_sessions p where p.session_id = v_sid) then
    raise exception 'otp_required';
  end if;
  select s.created_at into v_created from auth.sessions s where s.id = v_sid and s.user_id = v_uid;
  if v_created is null or v_created < now() - interval '15 minutes' then
    raise exception 'otp_required';
  end if;
  insert into private.owner_kyc (user_id, email_verified_at)
  values (v_uid, now())
  on conflict (user_id) do update set email_verified_at = excluded.email_verified_at;
  return jsonb_build_object('verified_at', now(), 'due_at', now() + interval '2 days');
end;
$$;
revoke all on function public.mark_email_verified() from public, anon;
grant execute on function public.mark_email_verified() to authenticated;

-- Owner's own KYC status (for showing "verify by" in the app).
create or replace function public.my_kyc_status()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'verified_at', k.email_verified_at,
    'due_at', k.email_verified_at + interval '2 days',
    'overdue', k.email_verified_at is null or k.email_verified_at < now() - interval '2 days'
  )
  from (select (select email_verified_at from private.owner_kyc where user_id = (select auth.uid())) as email_verified_at) k;
$$;
revoke all on function public.my_kyc_status() from public, anon;
grant execute on function public.my_kyc_status() to authenticated;
