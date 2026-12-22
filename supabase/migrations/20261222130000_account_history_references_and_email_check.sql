begin;

-- 1. History keeps account ids as plain references.
--
-- Deleting an Auth user cascades to public.cuentas, but history and audit
-- columns referenced cuentas(id) without an ON DELETE action. Every activated
-- account already appears as an audit actor, so no account could be deleted.
-- registros_auditoria is immutable (no update/delete triggers), so
-- `on delete set null` is not possible either. Actor/author columns now keep
-- the account uuid as a historical reference without a foreign key; readers
-- already use left joins to resolve the name when the account still exists.
--
-- Not changed: solicitudes_servicio.cliente_cuenta_id and
-- email_deliveries.client_id (live ownership), and the `on delete cascade`
-- links (clientes, taller_cuentas, cliente_cuentas, cliente_accesos).
alter table public.registros_auditoria drop constraint if exists registros_auditoria_actor_cuenta_id_fkey;
alter table public.registros_auditoria drop constraint if exists registros_auditoria_cliente_cuenta_id_fkey;
alter table public.historial_relaciones drop constraint if exists historial_relaciones_actor_cuenta_id_fkey;
alter table public.registros_generacion_backup drop constraint if exists registros_generacion_backup_actor_cuenta_id_fkey;
alter table public.conflictos_sync drop constraint if exists conflictos_sync_resolution_actor_cuenta_id_fkey;
alter table public.correcciones_certificado drop constraint if exists correcciones_certificado_autorizado_por_fkey;
alter table public.replacement_catalog_versions drop constraint if exists replacement_catalog_versions_created_by_fkey;
alter table public.visitas_servicio drop constraint if exists visitas_servicio_cierre_administrativo_por_fkey;
-- firmas_visita.cuenta_id is auth.uid() at signing time (who recorded the
-- signature) and captured_by_cuenta_id who captured it: both are history.
alter table public.firmas_visita drop constraint if exists firmas_visita_captured_by_cuenta_id_fkey;
alter table public.firmas_visita drop constraint if exists firmas_visita_cuenta_id_fkey;

-- 2. Email availability check before an administrator changes an email.
-- GoTrue answers an email already in use on update with an internal error
-- (unique users_email_partial_key) that cannot be told apart reliably, so the
-- Edge Function asks first.
create or replace function public.api_account_email_in_use(account_email text, except_account uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, auth
as $$
  select exists (
    select 1 from auth.users u
    where lower(btrim(u.email)) = lower(btrim(account_email))
      and (except_account is null or u.id <> except_account)
  );
$$;

revoke all on function public.api_account_email_in_use(text, uuid) from public, anon, authenticated;
grant execute on function public.api_account_email_in_use(text, uuid) to service_role;

commit;
