# Talleres sin cuenta: eliminar el taller y agregarle una cuenta de acceso

## Problema (reportado por el cliente, 2026-12-22)

- No hay forma de eliminar un Taller Móvil (solo existe "Eliminar cuenta", que conserva el taller).
- Un taller sin cuenta no se puede activar (el switch está deshabilitado a propósito en
  `src/components/talleres/talleres-panel.tsx`) y no hay forma de agregarle una cuenta: la cuenta solo
  se crea junto con el taller (`POST mobile-workshops`).

## Diseño

1. **Eliminar taller** (`DELETE mobile-workshops/:id` en `identity-admin`): RPC nueva
   `api_delete_workshop(target)`. Solo Administrador/Súper administrador activos. Rechaza si el taller
   todavía tiene cuenta (primero "Eliminar cuenta") o si tiene historial (filas en tablas que lo
   referencian sin `on delete cascade`: visitas, asignaciones, etc.) con un mensaje que sugiere dejarlo
   inactivo. Registra auditoría. Botón "Eliminar taller" con confirmación, visible solo si no tiene
   cuenta.
2. **Crear cuenta de acceso para un taller existente** (`POST mobile-workshops/:id/account`): mismos dos
   modos que el alta (invitación o contraseña, política compartida). RPC nueva que vincula la cuenta
   al taller existente (espejo de `api_create_workshop`) y **activa el taller** (el trigger
   `auth_user_activate_pending_cuenta` exige el taller activo para activar la cuenta). Rechaza si el
   taller ya tiene cuenta. Rollback con `deleteUser` si falla un paso.
3. Switch de activo: sigue deshabilitado sin cuenta, con el texto "Creá una cuenta de acceso para
   activarlo".

## Alcance autorizado

Solo talleres móviles. Sin commits ni ramas (preferencia del usuario: preguntar antes).

## Tareas

- [x] T1 — Base: migración con las 2 RPC (+ auditoría si `api_record_auth_event`/`record_audit_event`
  lo requiere) y pgTAP. Ruta: delegada (writer; 2+ archivos no triviales).
- [x] T2 — Edge `identity-admin`: `DELETE mobile-workshops/:id` y `POST mobile-workshops/:id/account`
  + tests. Ruta: delegada (mismo writer).
- [x] T3 — Front: botones "Eliminar taller" y "Crear cuenta de acceso" (diálogo con los dos modos,
  reutilizando el selector del alta) + texto del switch + traducciones + tests. Ruta: delegada.
- [x] T5 — Cambio de correo del taller directo por el administrador (sin correos de verificación):
  edge `POST mobile-workshops/:id/email` → `updateUserById({email, email_confirm:true})` + auditoría
  `email_changed_by_administrator`; front `mobileWorkshops.changeEmail` y textos. Ruta: delegada (mismo
  writer). pgTAP pendiente (T4).
- [x] T6 — Bugs del stack local: (1) eliminar cuenta fallaba por FKs de historial a `cuentas`
  (`registros_auditoria_actor_cuenta_id_fkey`, 23503); (2) correo en uso devolvía 502. Migración
  `20261222130000_account_history_references_and_email_check.sql` + edge. Ruta: delegada. pgTAP pendiente.
- [x] T4 — Verificación real en el stack local (pgTAP, edge, login con la cuenta agregada). Ruta:
  inline.

## Checks

`npm run typecheck`, `npm run lint`, `npm test` (PowerShell), pgTAP en el stack local, prueba real de
la edge.

## Progreso

- 2026-12-22 — T1, T2, T3 y T5 implementados (writer delegado). Sin commit (preferencia del usuario).
  - Migración `supabase/migrations/20261222120000_workshop_delete_and_attach_account.sql`:
    `api_delete_workshop`, `api_attach_workshop_account` y `api_record_workshop_account_event`
    (`create or replace` desde 20261019133615, agrega `email_changed_by_administrator`). pgTAP
    `supabase/tests/database/workshop_delete_and_attach_account.test.sql` (20 aserciones) escrito,
    **sin correr** (pendiente T4).
  - Decisión "historial": bloquea el borrado cualquier fila en una tabla que referencia
    `talleres_moviles` sin `on delete cascade` (se lee de `pg_constraint`: hoy `solicitudes_servicio`,
    `asignaciones_servicio`, `visitas_servicio`; cubre tablas futuras), y también una nómina
    (`nominas_jornada`, que sí cascadea) de hoy o un día pasado con al menos un técnico: registra quién
    trabajó. Nóminas futuras o vacías se borran con el taller. Con cuenta en `taller_cuentas` se rechaza
    aparte ("eliminá primero la cuenta"). Auditoría explícita `taller_movil_eliminado` (además del
    trigger genérico).
  - Edge: `DELETE mobile-workshops/:id`, `POST mobile-workshops/:id/account` (alta y agregar cuenta
    comparten `provisionWorkshopAccount`), `POST mobile-workshops/:id/email` directo; se quitó el envío
    SMTP (`sendWorkshopEmailChangeLink`) y `emailChangeRedirectTo`/`generateLink` de `_shared/admin.ts`.
    `route.ts` ya cubría las rutas (sin cambios). RED observado: 9 tests (T2) y 3 tests (T5) fallando
    antes de implementar.
  - Front: `workshops.delete`/`attachAccount`, `CamposAccesoTaller` (selector compartido),
    `CrearCuentaTallerDialog`, botones "Crear cuenta de acceso" / "Eliminar taller", textos del switch y
    del cambio de correo, traducciones.
  - Checks: vitest (supabase/functions, src/lib/api, src/lib/domain, src/components/talleres) 494/494;
    `npm run typecheck` OK; `npm run lint` OK; `npm test` 915/915 (88 archivos).
  - Pendiente T4: pgTAP en el stack local; confirmar que `updateUserById` con email actualiza
    `auth.identities.identity_data.email` (no verificado) y que se revocan las sesiones de la tablet.
  - Nota: si falla la activación con contraseña al agregar cuenta, el rollback borra el usuario de Auth
    pero el taller queda activo sin cuenta (el switch sigue deshabilitado hasta crear otra cuenta).
- 2026-12-22 — T6 (writer delegado).
  - Decisión: las columnas de actor/autor del historial guardan el uuid de la cuenta como referencia
    histórica sin FK. Se quitaron: `registros_auditoria_actor_cuenta_id_fkey`,
    `registros_auditoria_cliente_cuenta_id_fkey`, `historial_relaciones_actor_cuenta_id_fkey`,
    `registros_generacion_backup_actor_cuenta_id_fkey`, `conflictos_sync_resolution_actor_cuenta_id_fkey`,
    `correcciones_certificado_autorizado_por_fkey`, `replacement_catalog_versions_created_by_fkey`,
    `visitas_servicio_cierre_administrativo_por_fkey`, `firmas_visita_captured_by_cuenta_id_fkey`,
    `firmas_visita_cuenta_id_fkey` (`firmas_visita.cuenta_id` = `auth.uid()` al registrar la firma:
    historial). Quedan sin cascada solo `solicitudes_servicio.cliente_cuenta_id` y
    `email_deliveries.client_id`.
  - Lecturas: los `api_*` que resuelven el actor ya usan `left join` (auditoría y export); no se
    encontraron inner joins sobre columnas de historial.
  - `api_account_email_in_use(email, except)` (service_role); la edge lo consulta antes de
    `updateUserById` → 409 + auditoría `fallido/duplicate_email`; regex de respaldo con `unique`.
  - pgTAP `supabase/tests/database/account_history_references.test.sql` (9 aserciones), sin correr.
  - RED observado: 2 tests de edge fallando antes del cambio. Checks: vitest focalizado 497/497,
    typecheck OK, lint OK, `npm test` 918/918.
- 2026-12-22 — T4 (inline, stack local verif). Primera corrida encontró 2 bugs reales (T6): "Eliminar
  cuenta" fallaba siempre por `registros_auditoria_actor_cuenta_id_fkey` (23503) y correo duplicado
  daba 502. Tras T6 (migración 20261222130000): pgTAP `account_history_references` 9/9,
  `workshop_delete_and_attach_account` 20/20, `admin_set_account_password` 18/18,
  `account_access_security_phase3` 23/23. Edge real: eliminar cuenta → 200; agregar cuenta con
  contraseña → 200, ingresa y `context` activa; agregar otra vez → 409; cambio directo de correo → 200,
  refresh de la sesión previa → 400 (sesión revocada), correo nuevo ingresa, viejo no; identidad
  sincronizada; correo de otra cuenta → 409; eliminar taller con cuenta → 409; sin cuenta → 200 y
  desaparece; con historial (QA Taller Sur) → 409. `npm test` 918/918 (agente).
- Pendiente: navegador, e2e completo, commit. Publicar: `db push` (20261211120000, 20261222120000,
  20261222130000) → deploy `identity-admin` → front.
