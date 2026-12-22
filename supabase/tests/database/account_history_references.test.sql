begin;

select plan(9);

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-000000008301', 'histref-workshop@example.test', now()),
  ('00000000-0000-0000-0000-000000008302', 'histref-other@example.test', now());
insert into public.cuentas (id, rol, estado) values
  ('00000000-0000-0000-0000-000000008301', 'taller_movil', 'activa'),
  ('00000000-0000-0000-0000-000000008302', 'taller_movil', 'activa');
insert into public.talleres_moviles (id, nombre, activo) values
  ('00000000-0000-0000-0000-000000008310', 'Histref Taller', true);
insert into public.taller_cuentas (taller_movil_id, cuenta_id) values
  ('00000000-0000-0000-0000-000000008310', '00000000-0000-0000-0000-000000008301');

-- The account acts once, like the activation trigger does: it becomes an audit actor.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000008301', true);
select public.record_audit_event('histref_probe', 'cuenta', '00000000-0000-0000-0000-000000008301', 'exitoso', '{}', '{}',
  null, null, '00000000-0000-0000-0000-000000008301', null, null, null);
select set_config('request.jwt.claim.sub', '', true);

select ok(
  exists (select 1 from public.registros_auditoria where actor_cuenta_id = '00000000-0000-0000-0000-000000008301'),
  'the activated account has audit rows as actor'
);

-- History columns no longer reference cuentas: only live ownership links
-- without ON DELETE CASCADE remain.
select is(
  (select array_agg(format('%s.%s', con.conrelid::regclass, att.attname) order by format('%s.%s', con.conrelid::regclass, att.attname))
   from pg_constraint con
   join pg_attribute att on att.attrelid = con.conrelid and att.attnum = con.conkey[1]
   where con.contype = 'f' and con.confrelid = 'public.cuentas'::regclass and con.confdeltype <> 'c'),
  array['email_deliveries.client_id', 'solicitudes_servicio.cliente_cuenta_id'],
  'only live ownership links reference cuentas without cascade'
);
select ok(
  not exists (
    select 1 from pg_constraint con
    join pg_attribute att on att.attrelid = con.conrelid and att.attnum = any(con.conkey)
    where con.contype = 'f' and con.confrelid = 'public.cuentas'::regclass
      and (con.conrelid::regclass::text, att.attname) in (
        ('registros_auditoria', 'actor_cuenta_id'), ('registros_auditoria', 'cliente_cuenta_id'),
        ('historial_relaciones', 'actor_cuenta_id'), ('registros_generacion_backup', 'actor_cuenta_id'),
        ('conflictos_sync', 'resolution_actor_cuenta_id'), ('correcciones_certificado', 'autorizado_por'),
        ('replacement_catalog_versions', 'created_by'), ('visitas_servicio', 'cierre_administrativo_por'),
        ('firmas_visita', 'captured_by_cuenta_id'), ('firmas_visita', 'cuenta_id'))
  ),
  'history and actor columns have no foreign key to cuentas'
);

-- Deleting the Auth user (what GoTrue deleteUser does) now works.
select lives_ok(
  $$delete from auth.users where id = '00000000-0000-0000-0000-000000008301'$$,
  'an activated workshop account with audit rows can be deleted'
);
select ok(
  not exists (select 1 from public.cuentas where id = '00000000-0000-0000-0000-000000008301')
  and not exists (select 1 from public.taller_cuentas where cuenta_id = '00000000-0000-0000-0000-000000008301'),
  'the Cuenta and its workshop link are removed'
);
select ok(
  exists (select 1 from public.registros_auditoria where actor_cuenta_id = '00000000-0000-0000-0000-000000008301' and accion = 'histref_probe'),
  'its audit rows remain with the account id'
);
select ok(
  exists (select 1 from public.talleres_moviles where id = '00000000-0000-0000-0000-000000008310'),
  'the workshop is kept'
);

-- Email availability check.
set local role service_role;
select is(
  public.api_account_email_in_use(' HISTREF-OTHER@example.test ', '00000000-0000-0000-0000-000000008399'),
  true,
  'an email in use by another account is detected, case and spaces ignored'
);
select is(
  public.api_account_email_in_use('histref-other@example.test', '00000000-0000-0000-0000-000000008302')
    or public.api_account_email_in_use('histref-nadie@example.test', null),
  false,
  'the excepted account and unknown emails are not in use'
);

select * from extensions.finish(true);
rollback;
