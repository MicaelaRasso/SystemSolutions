begin;

-- Talleres Móviles sin Cuenta: eliminarlos o agregarles una Cuenta de acceso.
--
-- History rule for deleting a Taller Móvil:
--   * Any row in a table that references talleres_moviles WITHOUT
--     `on delete cascade` (solicitudes_certificado, asignaciones_servicio,
--     visitas_servicio, and any future one) is history: deleting is refused.
--     The check reads pg_constraint, so new references are covered too.
--   * nominas_jornada cascades, but a roster for today or a past day with at
--     least one Técnico records who worked that day: it also counts as history.
--     Future or empty rosters are planning data and are removed with the Taller.
--   * taller_cuentas cascades, but a linked Cuenta must be deleted first through
--     the account deletion flow (it also removes the Auth user).

create or replace function public.api_delete_workshop(target uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  workshop public.talleres_moviles%rowtype;
  reference record;
  referenced boolean;
  today date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  if not exists (
    select 1 from public.cuentas c where c.id = auth.uid()
      and c.rol in ('administrador_regular', 'super_administrador') and c.estado = 'activa'
  ) then
    raise exception using errcode = 'insufficient_privilege', message = 'Only an active Administrador can delete a Taller';
  end if;

  select * into workshop from public.talleres_moviles where id = target for update;
  if not found then
    raise exception using errcode = 'no_data_found', message = 'Taller not found';
  end if;

  if exists (select 1 from public.taller_cuentas where taller_movil_id = target) then
    raise exception using errcode = 'check_violation', message = 'Delete the workshop account before deleting the workshop';
  end if;

  for reference in
    select con.conrelid::regclass as table_name, att.attname as column_name
    from pg_constraint con
    join pg_attribute att on att.attrelid = con.conrelid and att.attnum = con.conkey[1]
    where con.contype = 'f'
      and con.confrelid = 'public.talleres_moviles'::regclass
      and con.confdeltype <> 'c'
  loop
    execute format('select exists (select 1 from %s where %I = $1)', reference.table_name, reference.column_name)
      into referenced using target;
    if referenced then
      raise exception using errcode = 'check_violation', message = 'This workshop has history and cannot be deleted; keep it inactive';
    end if;
  end loop;

  if exists (
    select 1 from public.nominas_jornada n
    where n.taller_movil_id = target and n.fecha <= today and cardinality(n.persona_ids) > 0
  ) then
    raise exception using errcode = 'check_violation', message = 'This workshop has history and cannot be deleted; keep it inactive';
  end if;

  delete from public.talleres_moviles where id = target;

  perform public.record_audit_event(
    'taller_movil_eliminado', 'taller_movil', target, 'exitoso',
    jsonb_build_object('nombre', workshop.nombre, 'activo', workshop.activo),
    jsonb_build_object('id', target)
  );

  return jsonb_build_object('deleted', true);
end;
$$;

-- Mirrors api_create_workshop for an existing Taller without a Cuenta. The
-- Taller is activated so the Auth confirmation trigger
-- (auth_user_activate_pending_cuenta) can activate the new pending Cuenta.
create or replace function public.api_attach_workshop_account(target uuid, account_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare result jsonb;
begin
  if not exists (
    select 1 from public.cuentas c where c.id = auth.uid()
      and c.rol in ('administrador_regular', 'super_administrador') and c.estado = 'activa'
  ) then
    raise exception using errcode = 'insufficient_privilege', message = 'Only an active Administrador can create a Taller account';
  end if;

  perform 1 from public.talleres_moviles where id = target for update;
  if not found then
    raise exception using errcode = 'no_data_found', message = 'Taller not found';
  end if;

  if exists (select 1 from public.taller_cuentas where taller_movil_id = target) then
    raise exception using errcode = 'check_violation', message = 'This workshop already has an account';
  end if;

  update public.talleres_moviles set activo = true where id = target and not activo;
  insert into public.cuentas(id, rol, estado, activo) values (account_id, 'taller_movil', 'pendiente', false);
  insert into public.taller_cuentas(taller_movil_id, cuenta_id) values (target, account_id);

  select row into result from public.api_workshops() row where (row->>'id')::uuid = target;
  return result;
end;
$$;

-- The administrator changes a Taller Móvil email directly (no verification
-- emails): the audit allowlist accepts email_changed_by_administrator.
-- Latest definition: 20261019133615_manage_mobile_workshop_accounts.sql.
create or replace function public.api_record_workshop_account_event(
  target uuid,
  action_name text,
  event_outcome text default 'exitoso',
  event_details jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare actor_role public.rol;
begin
  select c.rol into actor_role
  from public.cuentas c
  where c.id = auth.uid() and c.estado = 'activa';

  if actor_role is null or actor_role not in ('administrador_regular', 'super_administrador') then
    raise exception using errcode = '42501', message = 'Only an active Administrador can manage Taller Móvil accounts';
  end if;
  if action_name is null or action_name not in ('email_change_requested', 'email_changed_by_administrator', 'account_deleted')
    or event_outcome is null or event_outcome not in ('exitoso', 'fallido', 'solicitado') then
    raise exception using errcode = '22023', message = 'Unsupported Taller Móvil account event';
  end if;
  if coalesce(event_details, '{}'::jsonb)::text ~* '"(password|new_password|access_token|refresh_token|token|authorization)"[[:space:]]*:' then
    raise exception using errcode = '22023', message = 'Credentials and tokens cannot be audited';
  end if;
  if action_name in ('email_change_requested', 'email_changed_by_administrator') and not exists (
    select 1 from public.cuentas c
    join public.taller_cuentas tc on tc.cuenta_id = c.id
    where c.id = target and c.rol = 'taller_movil'
  ) then
    raise exception using errcode = 'P0002', message = 'Taller Móvil account was not found';
  end if;

  return public.record_audit_event(
    action_name, 'cuenta', target,
    case when event_outcome = 'solicitado' then 'exitoso' else event_outcome end,
    coalesce(event_details, '{}'::jsonb) || case when event_outcome = 'solicitado' then '{"status":"solicitado"}'::jsonb else '{}'::jsonb end,
    '{}'
  );
end;
$$;

revoke all on function public.api_delete_workshop(uuid), public.api_attach_workshop_account(uuid, uuid),
  public.api_record_workshop_account_event(uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.api_delete_workshop(uuid), public.api_attach_workshop_account(uuid, uuid),
  public.api_record_workshop_account_event(uuid, text, text, jsonb) to service_role;

commit;
