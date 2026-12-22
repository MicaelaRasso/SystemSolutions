begin;

select plan(18);

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-000000008101', 'pwset-super@example.test', now()),
  ('00000000-0000-0000-0000-000000008102', 'pwset-admin@example.test', now()),
  ('00000000-0000-0000-0000-000000008103', 'pwset-super-2@example.test', now()),
  ('00000000-0000-0000-0000-000000008104', 'pwset-admin-2@example.test', now()),
  ('00000000-0000-0000-0000-000000008105', 'pwset-workshop@example.test', now()),
  ('00000000-0000-0000-0000-000000008106', 'pwset-pending-workshop@example.test', null),
  ('00000000-0000-0000-0000-000000008107', 'pwset-client@example.test', now()),
  ('00000000-0000-0000-0000-000000008108', 'pwset-disabled-admin@example.test', now());

insert into public.cuentas (id, rol, estado) values
  ('00000000-0000-0000-0000-000000008101', 'super_administrador', 'activa'),
  ('00000000-0000-0000-0000-000000008102', 'administrador_regular', 'activa'),
  ('00000000-0000-0000-0000-000000008103', 'super_administrador', 'activa'),
  ('00000000-0000-0000-0000-000000008104', 'administrador_regular', 'activa'),
  ('00000000-0000-0000-0000-000000008105', 'taller_movil', 'activa'),
  ('00000000-0000-0000-0000-000000008106', 'taller_movil', 'pendiente'),
  ('00000000-0000-0000-0000-000000008107', 'cliente', 'activa'),
  ('00000000-0000-0000-0000-000000008108', 'administrador_regular', 'deshabilitada');

insert into public.clientes (cuenta_id, nombre, activo) values
  ('00000000-0000-0000-0000-000000008107', 'Pwset Cliente', true);
insert into public.talleres_moviles (id, nombre, activo) values
  ('00000000-0000-0000-0000-000000008110', 'Pwset Taller', true),
  ('00000000-0000-0000-0000-000000008111', 'Pwset Taller pendiente', true);
insert into public.taller_cuentas (taller_movil_id, cuenta_id) values
  ('00000000-0000-0000-0000-000000008110', '00000000-0000-0000-0000-000000008105'),
  ('00000000-0000-0000-0000-000000008111', '00000000-0000-0000-0000-000000008106');

-- Simula el actor que fija la Edge: setea el claim sub sin pasar por el gateway
-- (el gateway rechaza actores inactivos y aquí también se prueba ese caso).
create function public.test_pwset_actor(target uuid)
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', target::text, true);
end;
$$;
grant execute on function public.test_pwset_actor(uuid) to service_role;

set local role service_role;
select set_config('request.jwt.claim.role', 'service_role', true);

-- Administrador regular
select public.test_pwset_actor('00000000-0000-0000-0000-000000008102');
select is((public.api_authorize_account_password_set('00000000-0000-0000-0000-000000008105')->'data'->>'rol'), 'taller_movil', 'Administrador can set a Taller Móvil password');
select is((public.api_authorize_account_password_set('00000000-0000-0000-0000-000000008106')->'data'->>'estado'), 'pendiente', 'Administrador can set a pending Taller Móvil password and sees its state');
select is((public.api_authorize_account_password_set('00000000-0000-0000-0000-000000008104')->'error'->>'code'), 'forbidden', 'Administrador cannot set another Administrador password');
select is((public.api_authorize_account_password_set('00000000-0000-0000-0000-000000008101')->'error'->>'code'), 'forbidden', 'Administrador cannot set a Súper administrador password');
select is((public.api_authorize_account_password_set('00000000-0000-0000-0000-000000008102')->'error'->>'code'), 'forbidden', 'Administrador cannot set its own password here');
select is((public.api_authorize_account_password_set('00000000-0000-0000-0000-000000008107')->'error'->>'code'), 'forbidden', 'Administrador cannot set a Cliente password');
select is((public.api_authorize_account_password_set('00000000-0000-0000-0000-000000008199')->'error'->>'code'), 'not_found', 'unknown target is not found');
select lives_ok($$select public.api_record_auth_event('account_password_set_by_admin', '00000000-0000-0000-0000-000000008105', 'exitoso', '{}')$$, 'audit accepts a password set by an Administrador for a Taller Móvil');
select throws_ok($$select public.api_record_auth_event('account_password_set_by_admin', '00000000-0000-0000-0000-000000008104', 'exitoso', '{}')$$, '42501', 'Only a Súper administrador can recover an administrator account', 'audit rejects an Administrador setting another administrator password');
select throws_ok($$select public.api_record_auth_event('account_password_set_by_admin', '00000000-0000-0000-0000-000000008105', 'exitoso', '{"password":"Secreto1!"}')$$, '22023', 'Credentials and tokens cannot be audited', 'audit rejects password material');

-- Súper administrador
select public.test_pwset_actor('00000000-0000-0000-0000-000000008101');
select is((public.api_authorize_account_password_set('00000000-0000-0000-0000-000000008105')->'data'->>'id'), '00000000-0000-0000-0000-000000008105', 'Súper administrador can set a Taller Móvil password');
select is((public.api_authorize_account_password_set('00000000-0000-0000-0000-000000008104')->'data'->>'rol'), 'administrador_regular', 'Súper administrador can set an Administrador password');
select is((public.api_authorize_account_password_set('00000000-0000-0000-0000-000000008103')->'data'->>'rol'), 'super_administrador', 'Súper administrador can set another Súper administrador password');
select is((public.api_authorize_account_password_set('00000000-0000-0000-0000-000000008101')->'error'->>'code'), 'forbidden', 'Súper administrador cannot set its own password here');
select is((public.api_authorize_account_password_set('00000000-0000-0000-0000-000000008107')->'error'->>'code'), 'forbidden', 'Súper administrador cannot set a Cliente password');
select lives_ok($$select public.api_record_auth_event('account_password_set_by_admin', '00000000-0000-0000-0000-000000008104', 'fallido', '{"reason":"auth_update_failed"}')$$, 'audit accepts a failed password set by a Súper administrador');

-- Otros actores
select public.test_pwset_actor('00000000-0000-0000-0000-000000008108');
select is((public.api_authorize_account_password_set('00000000-0000-0000-0000-000000008105')->'error'->>'code'), 'forbidden', 'a disabled Administrador cannot set passwords');
select public.test_pwset_actor('00000000-0000-0000-0000-000000008105');
select is((public.api_authorize_account_password_set('00000000-0000-0000-0000-000000008106')->'error'->>'code'), 'forbidden', 'a Taller Móvil cannot set passwords');

select * from extensions.finish(true);
rollback;
