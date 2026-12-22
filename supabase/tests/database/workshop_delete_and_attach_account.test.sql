begin;

select plan(20);

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-000000008201', 'wsdel-admin@example.test', now()),
  ('00000000-0000-0000-0000-000000008202', 'wsdel-disabled-admin@example.test', now()),
  ('00000000-0000-0000-0000-000000008203', 'wsdel-workshop@example.test', now()),
  ('00000000-0000-0000-0000-000000008204', 'wsdel-client@example.test', now()),
  ('00000000-0000-0000-0000-000000008205', 'wsdel-new-account@example.test', null),
  ('00000000-0000-0000-0000-000000008206', 'wsdel-second-account@example.test', null),
  ('00000000-0000-0000-0000-000000008207', 'wsdel-super@example.test', now());

insert into public.cuentas (id, rol, estado) values
  ('00000000-0000-0000-0000-000000008201', 'administrador_regular', 'activa'),
  ('00000000-0000-0000-0000-000000008202', 'administrador_regular', 'deshabilitada'),
  ('00000000-0000-0000-0000-000000008203', 'taller_movil', 'activa'),
  ('00000000-0000-0000-0000-000000008204', 'cliente', 'activa'),
  ('00000000-0000-0000-0000-000000008207', 'super_administrador', 'activa');

insert into public.clientes (cuenta_id, nombre) values
  ('00000000-0000-0000-0000-000000008204', 'Wsdel Cliente');

insert into public.talleres_moviles (id, nombre, activo) values
  ('00000000-0000-0000-0000-000000008210', 'Wsdel con cuenta', true),
  ('00000000-0000-0000-0000-000000008211', 'Wsdel con solicitud', false),
  ('00000000-0000-0000-0000-000000008212', 'Wsdel con nomina pasada', false),
  ('00000000-0000-0000-0000-000000008213', 'Wsdel limpio', false),
  ('00000000-0000-0000-0000-000000008214', 'Wsdel para cuenta', false);
insert into public.taller_cuentas (taller_movil_id, cuenta_id) values
  ('00000000-0000-0000-0000-000000008210', '00000000-0000-0000-0000-000000008203');

insert into public.personas (id, nombre, apellido, dni) values
  ('00000000-0000-0000-0000-000000008220', 'Wsdel', 'Tecnico', 'WSDEL-8220');

-- History: a Solicitud de servicio references the Taller (no cascade).
alter table public.solicitudes_servicio disable trigger user;
insert into public.yacimientos (id, cliente_cuenta_id, nombre, provincia, operadora, contratista) values
  ('00000000-0000-0000-0000-000000008230', '00000000-0000-0000-0000-000000008204', 'Wsdel Yacimiento', 'Neuquen', 'Wsdel Operadora', 'Wsdel Contratista');
insert into public.solicitudes_servicio (id, cliente_cuenta_id, yacimiento_id, taller_movil_id) values
  ('00000000-0000-0000-0000-000000008231', '00000000-0000-0000-0000-000000008204', '00000000-0000-0000-0000-000000008230', '00000000-0000-0000-0000-000000008211');
alter table public.solicitudes_servicio enable trigger user;

-- History: a past roster with a Técnico (nominas_jornada cascades, but counts).
insert into public.nominas_jornada (taller_movil_id, fecha, persona_ids) values
  ('00000000-0000-0000-0000-000000008212', date '2020-01-06', array['00000000-0000-0000-0000-000000008220'::uuid]);
-- Not history: a future roster on the clean Taller is removed with it.
insert into public.nominas_jornada (taller_movil_id, fecha, persona_ids) values
  ('00000000-0000-0000-0000-000000008213', date '2099-01-05', array['00000000-0000-0000-0000-000000008220'::uuid]);

create function public.test_wsdel_actor(target uuid)
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', target::text, true);
end;
$$;
grant execute on function public.test_wsdel_actor(uuid) to service_role;

set local role service_role;
select set_config('request.jwt.claim.role', 'service_role', true);

-- Non-administrators are denied.
select public.test_wsdel_actor('00000000-0000-0000-0000-000000008203');
select throws_ok($$select public.api_delete_workshop('00000000-0000-0000-0000-000000008213')$$, '42501', 'Only an active Administrador can delete a Taller', 'a Taller Móvil cannot delete a Taller');
select throws_ok($$select public.api_attach_workshop_account('00000000-0000-0000-0000-000000008214', '00000000-0000-0000-0000-000000008205')$$, '42501', 'Only an active Administrador can create a Taller account', 'a Taller Móvil cannot attach an account');
select public.test_wsdel_actor('00000000-0000-0000-0000-000000008202');
select throws_ok($$select public.api_delete_workshop('00000000-0000-0000-0000-000000008213')$$, '42501', 'Only an active Administrador can delete a Taller', 'a disabled Administrador cannot delete a Taller');
select throws_ok($$select public.api_attach_workshop_account('00000000-0000-0000-0000-000000008214', '00000000-0000-0000-0000-000000008205')$$, '42501', 'Only an active Administrador can create a Taller account', 'a disabled Administrador cannot attach an account');

-- Delete rules.
select public.test_wsdel_actor('00000000-0000-0000-0000-000000008201');
select throws_ok($$select public.api_delete_workshop('00000000-0000-0000-0000-000000008299')$$, 'P0002', 'Taller not found', 'unknown Taller is not found');
select throws_ok($$select public.api_delete_workshop('00000000-0000-0000-0000-000000008210')$$, '23514', 'Delete the workshop account before deleting the workshop', 'a Taller with an account cannot be deleted');
select throws_ok($$select public.api_delete_workshop('00000000-0000-0000-0000-000000008211')$$, '23514', 'This workshop has history and cannot be deleted; keep it inactive', 'a Taller referenced by a Solicitud cannot be deleted');
select throws_ok($$select public.api_delete_workshop('00000000-0000-0000-0000-000000008212')$$, '23514', 'This workshop has history and cannot be deleted; keep it inactive', 'a Taller with a past roster cannot be deleted');
select is(public.api_delete_workshop('00000000-0000-0000-0000-000000008213')->>'deleted', 'true', 'a clean Taller is deleted');
select ok(not exists (select 1 from public.talleres_moviles where id = '00000000-0000-0000-0000-000000008213'), 'the deleted Taller is gone');
select ok(not exists (select 1 from public.nominas_jornada where taller_movil_id = '00000000-0000-0000-0000-000000008213'), 'its future roster is removed with it');
select ok(exists (select 1 from public.registros_auditoria where accion = 'taller_movil_eliminado' and objetivo_id = '00000000-0000-0000-0000-000000008213' and actor_cuenta_id = '00000000-0000-0000-0000-000000008201'), 'the deletion is audited');

-- Attach rules.
select throws_ok($$select public.api_attach_workshop_account('00000000-0000-0000-0000-000000008299', '00000000-0000-0000-0000-000000008205')$$, 'P0002', 'Taller not found', 'attach to an unknown Taller is not found');
select throws_ok($$select public.api_attach_workshop_account('00000000-0000-0000-0000-000000008210', '00000000-0000-0000-0000-000000008205')$$, '23514', 'This workshop already has an account', 'a Taller that already has an account is refused');
select is(public.api_attach_workshop_account('00000000-0000-0000-0000-000000008214', '00000000-0000-0000-0000-000000008205')->>'usuario_id', '00000000-0000-0000-0000-000000008205', 'attach returns the Taller row with the new account');
select ok((select activo from public.talleres_moviles where id = '00000000-0000-0000-0000-000000008214')
  and exists (select 1 from public.taller_cuentas where taller_movil_id = '00000000-0000-0000-0000-000000008214' and cuenta_id = '00000000-0000-0000-0000-000000008205')
  and exists (select 1 from public.cuentas where id = '00000000-0000-0000-0000-000000008205' and rol = 'taller_movil' and estado = 'pendiente'),
  'attach activates the Taller, links a pending Taller Móvil account');

-- Direct email change by an Administrador is auditable.
select lives_ok($$select public.api_record_workshop_account_event('00000000-0000-0000-0000-000000008203', 'email_changed_by_administrator', 'exitoso', '{}')$$, 'audit accepts a direct email change of a Taller Móvil account');
select throws_ok($$select public.api_record_workshop_account_event('00000000-0000-0000-0000-000000008204', 'email_changed_by_administrator', 'exitoso', '{}')$$, 'P0002', 'Taller Móvil account was not found', 'audit rejects a direct email change of a non Taller Móvil account');
select throws_ok($$select public.api_record_workshop_account_event('00000000-0000-0000-0000-000000008203', 'email_changed_by_administrator', 'fallido', '{"token":"x"}')$$, '22023', 'Credentials and tokens cannot be audited', 'audit rejects token material');

select public.test_wsdel_actor('00000000-0000-0000-0000-000000008207');
select throws_ok($$select public.api_attach_workshop_account('00000000-0000-0000-0000-000000008214', '00000000-0000-0000-0000-000000008206')$$, '23514', 'This workshop already has an account', 'a second account cannot be attached');

select * from extensions.finish(true);
rollback;
