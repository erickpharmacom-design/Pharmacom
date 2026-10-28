-- Sessão do hub: acesso válido por 7 dias, renovável pelo refresh token até 30 dias do login;
-- depois disso, login de novo.
--
-- Antes: o login criava a sessão com 2 horas, e acesso e refresh venciam juntos (uma só
-- coluna expires_at), então o refresh nunca conseguia renovar um acesso vencido. Além disso,
-- refresh_session falhava sempre com 'column reference "expires_at" is ambiguous' (a coluna de
-- saída do RETURNS TABLE colidia com a da tabela).
--
-- expires_at continua sendo o vencimento do acesso (validate_session não muda);
-- refresh_expires_at é o limite fixo da sessão, preenchido pelo default no login.

alter table sessions_hub.sessions
  add column if not exists refresh_expires_at timestamptz;

update sessions_hub.sessions
   set refresh_expires_at = created_at + interval '30 days'
 where refresh_expires_at is null;

alter table sessions_hub.sessions
  alter column refresh_expires_at set default (now() + interval '30 days'),
  alter column refresh_expires_at set not null;

CREATE OR REPLACE FUNCTION sessions_hub.login_user(p_email text, p_password text, p_ip_address inet DEFAULT NULL::inet, p_user_agent text DEFAULT NULL::text) RETURNS TABLE(success boolean, message text, session_id uuid, user_id uuid, access_token text, refresh_token text, expires_at timestamp with time zone)
    LANGUAGE plpgsql SECURITY DEFINER
    AS $$declare
  v_user sessions_hub.users;
  v_access_token text;
  v_refresh_token text;
  v_access_token_hash text;
  v_refresh_token_hash text;
  v_session_id uuid;
  v_expires_at timestamptz;
  v_now timestamptz := now();
  v_new_failed_attempts integer;
begin
  if p_email is null or p_password is null then
    return query
    select
      false,
      'email and password are required',
      null::uuid,
      null::uuid,
      null::text,
      null::text,
      null::timestamptz;
    return;
  end if;

  select *
    into v_user
  from sessions_hub.users
  where email = lower(trim(p_email))
  for update;

  if v_user.id is null then
    return query
    select
      false,
      'invalid credentials',
      null::uuid,
      null::uuid,
      null::text,
      null::text,
      null::timestamptz;
    return;
  end if;

  if not v_user.is_active then
    return query
    select
      false,
      'user is inactive',
      null::uuid,
      v_user.id,
      null::text,
      null::text,
      null::timestamptz;
    return;
  end if;

  if v_user.locked_until is not null and v_user.locked_until > v_now then
    return query
    select
      false,
      'too many attempts, try later',
      null::uuid,
      v_user.id,
      null::text,
      null::text,
      null::timestamptz;
    return;
  end if;

  if v_user.password_hash <> extensions.crypt(p_password, v_user.password_hash) then
    v_new_failed_attempts := v_user.failed_attempts + 1;

    update sessions_hub.users
       set failed_attempts = v_new_failed_attempts,
           locked_until = case
             when v_new_failed_attempts >= 5 then v_now + interval '15 minutes'
             else null
           end,
           updated_at = v_now
     where id = v_user.id;

    return query
    select
      false,
      case
        when v_new_failed_attempts >= 5 then 'too many attempts, try later'
        else 'invalid credentials'
      end,
      null::uuid,
      v_user.id,
      null::text,
      null::text,
      null::timestamptz;
    return;
  end if;

  update sessions_hub.users
     set failed_attempts = 0,
         locked_until = null,
         last_login_at = v_now,
         updated_at = v_now
   where id = v_user.id;

  v_access_token := encode(extensions.gen_random_bytes(32), 'hex');
  v_refresh_token := encode(extensions.gen_random_bytes(32), 'hex');

  v_access_token_hash := encode(extensions.digest(v_access_token, 'sha256'), 'hex');
  v_refresh_token_hash := encode(extensions.digest(v_refresh_token, 'sha256'), 'hex');

  v_session_id := extensions.gen_random_uuid();
  v_expires_at := v_now + interval '7 days';

  insert into sessions_hub.sessions (
    id,
    user_id,
    access_token_hash,
    refresh_token_hash,
    expires_at,
    ip_address,
    user_agent
  )
  values (
    v_session_id,
    v_user.id,
    v_access_token_hash,
    v_refresh_token_hash,
    v_expires_at,
    p_ip_address,
    p_user_agent
  );

  insert into sessions_hub.auth_events (
    user_id,
    session_id,
    event_type,
    ip_address,
    user_agent
  )
  values (
    v_user.id,
    v_session_id,
    'login',
    p_ip_address,
    p_user_agent
  );

  return query
  select
    true,
    'login successful',
    v_session_id,
    v_user.id,
    v_access_token,
    v_refresh_token,
    v_expires_at;
end;$$;

CREATE OR REPLACE FUNCTION sessions_hub.refresh_session(p_refresh_token text, p_ip_address inet DEFAULT NULL::inet, p_user_agent text DEFAULT NULL::text) RETURNS TABLE(session_id uuid, user_id uuid, access_token text, refresh_token text, expires_at timestamp with time zone)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'sessions_hub', 'public'
    AS $$
declare
  v_session sessions_hub.sessions;
  v_access_token text;
  v_refresh_token text;
  v_access_token_hash text;
  v_refresh_token_hash text;
  v_now timestamptz := now();
begin
  if p_refresh_token is null then
    raise exception 'refresh token is required';
  end if;

  -- O refresh vale até o limite fixo da sessão (30 dias do login), mesmo com o acesso vencido.
  select s.*
    into v_session
  from sessions_hub.sessions s
  where s.refresh_token_hash = encode(extensions.digest(p_refresh_token, 'sha256'), 'hex')
    and s.is_revoked = false
    and s.refresh_expires_at > v_now;

  if v_session.id is null then
    raise exception 'invalid refresh token';
  end if;

  v_access_token := encode(extensions.gen_random_bytes(32), 'hex');
  v_refresh_token := encode(extensions.gen_random_bytes(32), 'hex');

  v_access_token_hash := encode(extensions.digest(v_access_token, 'sha256'), 'hex');
  v_refresh_token_hash := encode(extensions.digest(v_refresh_token, 'sha256'), 'hex');

  update sessions_hub.sessions
     set access_token_hash = v_access_token_hash,
         refresh_token_hash = v_refresh_token_hash,
         updated_at = v_now,
         expires_at = least(v_now + interval '7 days', v_session.refresh_expires_at),
         ip_address = coalesce(p_ip_address, ip_address),
         user_agent = coalesce(p_user_agent, user_agent)
   where id = v_session.id;

  insert into sessions_hub.auth_events (
    user_id,
    session_id,
    event_type,
    ip_address,
    user_agent,
    metadata
  )
  values (
    v_session.user_id,
    v_session.id,
    'login',
    p_ip_address,
    p_user_agent,
    jsonb_build_object('type', 'refresh')
  );

  return query
  select
    v_session.id,
    v_session.user_id,
    v_access_token,
    v_refresh_token,
    least(v_now + interval '7 days', v_session.refresh_expires_at);
end;
$$;
