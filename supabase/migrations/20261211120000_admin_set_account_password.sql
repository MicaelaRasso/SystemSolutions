-- Restablecer la contraseña de otra Cuenta desde el panel (sin correo).
-- La Edge `identity-admin` (POST accounts/:id/password) valida la política,
-- pide esta autorización y recién entonces llama a Auth (updateUserById).
--
-- Reglas:
--   * actor: Administrador o Súper administrador activo;
--   * nunca la propia Cuenta (para eso está "Seguridad de la cuenta");
--   * Taller Móvil: cualquiera de los dos roles administradores;
--   * Cuentas de administrador: solo el Súper administrador;
--   * Cuentas de Cliente: fuera de alcance.
create or replace function public.api_authorize_account_password_set(target uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, auth
as $$
declare actor_role public.rol; target_role public.rol; target_state public.estado_cuenta;
begin
  select c.rol into actor_role from public.cuentas c where c.id = auth.uid() and c.estado = 'activa';
  if actor_role not in ('administrador_regular', 'super_administrador') or actor_role is null then
    return jsonb_build_object('data', null, 'error', jsonb_build_object('code', 'forbidden', 'message', 'Only an active Administrador can set account passwords'));
  end if;
  select c.rol, c.estado into target_role, target_state from public.cuentas c where c.id = target;
  if target_role is null then
    return jsonb_build_object('data', null, 'error', jsonb_build_object('code', 'not_found', 'message', 'Account was not found'));
  end if;
  if target = auth.uid() then
    return jsonb_build_object('data', null, 'error', jsonb_build_object('code', 'forbidden', 'message', 'Use account security to change your own password'));
  end if;
  if target_role in ('administrador_regular', 'super_administrador') and actor_role <> 'super_administrador' then
    return jsonb_build_object('data', null, 'error', jsonb_build_object('code', 'forbidden', 'message', 'Only a Súper administrador can set administrator passwords'));
  end if;
  if target_role not in ('taller_movil', 'administrador_regular', 'super_administrador') then
    return jsonb_build_object('data', null, 'error', jsonb_build_object('code', 'forbidden', 'message', 'This account password cannot be set by an administrator'));
  end if;
  return jsonb_build_object('data', jsonb_build_object('id', target, 'rol', target_role, 'estado', target_state), 'error', null);
end;
$$;

revoke all on function public.api_authorize_account_password_set(uuid) from public, anon, authenticated;
grant execute on function public.api_authorize_account_password_set(uuid) to service_role;

-- Última definición: 20261006151926_account_access_security_phase3.sql.
-- Suma `account_password_set_by_admin` con las mismas reglas de actor que el
-- restablecimiento por correo, y además solo para Taller Móvil o administradores.
create or replace function public.api_record_auth_event(
  action_name text,
  target_account uuid default null,
  event_outcome text default 'exitoso',
  event_details jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare actor_role public.rol; actor_state public.estado_cuenta; target_role public.rol;
  allowed_actions constant text[] := array[
    'account_invited', 'account_invitation_resent', 'account_invitation_accepted',
    'account_password_reset_requested', 'account_email_changed', 'account_enabled',
    'account_disabled', 'account_reactivated', 'account_sessions_revoked', 'account_admin_denied',
    'email_change_requested', 'password_recovery_requested', 'account_password_set_by_admin'
  ];
begin
  select c.rol, c.estado into actor_role, actor_state from public.cuentas c where c.id = auth.uid();
  if auth.uid() is null or actor_role is null then
    raise exception using errcode = '42501', message = 'An authenticated account actor is required';
  end if;
  if actor_state <> 'activa' then
    raise exception using errcode = '42501', message = 'An active account actor is required';
  end if;
  if action_name <> all(allowed_actions) or event_outcome not in ('exitoso', 'fallido', 'solicitado') then
    raise exception using errcode = '22023', message = 'Unsupported account security audit event';
  end if;
  if coalesce(event_details, '{}'::jsonb)::text ~* '"(password|new_password|access_token|refresh_token|token|authorization)"[[:space:]]*:' then
    raise exception using errcode = '22023', message = 'Credentials and tokens cannot be audited';
  end if;
  if action_name = 'email_change_requested' and target_account is distinct from auth.uid() then
    raise exception using errcode = '42501', message = 'Email changes can only be audited for the requesting account';
  end if;
  if action_name in ('account_invitation_resent', 'account_password_reset_requested', 'password_recovery_requested', 'account_password_set_by_admin') then
    if actor_role not in ('administrador_regular', 'super_administrador') then
      raise exception using errcode = '42501', message = 'Only an Administrador can initiate account recovery';
    end if;
    select c.rol into target_role from public.cuentas c where c.id = target_account;
    if target_role in ('administrador_regular', 'super_administrador') and actor_role <> 'super_administrador' then
      raise exception using errcode = '42501', message = 'Only a Súper administrador can recover an administrator account';
    end if;
    if action_name = 'account_password_set_by_admin'
      and (target_role is null or target_role not in ('taller_movil', 'administrador_regular', 'super_administrador')) then
      raise exception using errcode = '42501', message = 'This account password cannot be set by an administrator';
    end if;
  end if;
  return public.record_audit_event(
    action_name, 'cuenta', target_account,
    case when event_outcome = 'solicitado' then 'exitoso' else event_outcome end,
    coalesce(event_details, '{}'::jsonb) || case when event_outcome = 'solicitado' then '{"status":"solicitado"}'::jsonb else '{}'::jsonb end,
    '{}'::jsonb
  );
end;
$$;

revoke all on function public.api_record_auth_event(text, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.api_record_auth_event(text, uuid, text, jsonb) to service_role;
