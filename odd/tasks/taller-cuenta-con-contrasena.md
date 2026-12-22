# Taller móvil: crear la cuenta con contraseña o por invitación

## Objetivo

Al crear un Taller Móvil, el administrador elige entre dos formas de dar acceso:

1. **Enviar invitación** (comportamiento actual): se envía un correo y la persona elige su contraseña.
2. **Definir contraseña ahora**: el administrador carga correo y contraseña; la cuenta queda activa
   al instante, sin enviar correo ni verificarlo (permite correos genéricos o inexistentes).

## Por qué

El cliente quiere cuentas de taller compartidas, a veces con correos que no existen, y hoy el SMTP de
producción (Resend) no está configurado, así que las invitaciones no llegan.

## Diseño

- Edge `identity-admin`, `POST mobile-workshops`: si el body trae `password`, en vez de
  `inviteUserByEmail` se usa `auth.admin.createUser({ email, email_confirm: false })` (no envía
  correo), luego `api_create_workshop` (cuenta `pendiente`), y por último
  `auth.admin.updateUserById(id, { password, email_confirm: true })`. Esa actualización dispara el
  trigger existente `auth_user_activate_pending_cuenta` (migración 20261006151926), que pasa la
  cuenta a `activa`. Sin migración nueva. Si falla un paso, se revierte borrando el usuario de Auth.
- La contraseña se valida en el servidor con la misma política que el front
  (`problemaContrasena`, `src/lib/domain/rules.ts`): mínimo 8, minúscula, mayúscula, número y
  carácter especial.
- Front: el diálogo de alta de taller ofrece elegir el modo; en modo contraseña muestra contraseña y
  repetición con la ayuda `AYUDA_CONTRASENA`.

## Alcance autorizado

Solo talleres móviles (no administradores ni usuarios de cliente). Sin commits ni ramas (preferencia
del usuario: preguntar antes).

## Tareas

- [x] T1 — Edge: modo contraseña en `POST mobile-workshops` + validación de política + tests.
  Ruta: delegada (writer; 2+ archivos no triviales).
- [x] T2 — Front: `workshops.create` acepta `password` opcional; diálogo con selector de modo + tests.
  Ruta: delegada (mismo writer).
- [x] T3 — Verificación: typecheck, lint, tests unitarios, tests de la edge; prueba real en el stack
  local (crear taller con contraseña e ingresar con ella).

### Ampliación (pedido del 2026-12-11)

Restablecer contraseña desde el panel, y las mismas opciones para cuentas de administrador.
Ya verificado: solo el Súper administrador puede crear administradores
(`api_authorize_admin_account_create`, migración 20261006151926, y ruta `/superadmin`).

Reglas de autorización del restablecimiento: Taller Móvil → Administrador o Súper administrador;
cuenta de administrador (cualquiera de los dos roles) → solo Súper administrador; nunca la propia
cuenta (para eso está "Seguridad de la cuenta"); cuentas de cliente fuera de alcance. Si la cuenta
estaba pendiente de invitación, restablecer la contraseña también la confirma y la activa.

- [x] T4 — Base + edge: RPC de autorización (migración nueva + pgTAP) y ruta
  `POST accounts/:id/password` en `identity-admin` (política, `updateUserById`, auditoría) + tests.
  Ruta: delegada (writer).
- [x] T5 — Edge: `POST accounts/administrators` con `password` opcional (mismo patrón que talleres)
  + tests. Ruta: delegada (mismo writer).
- [x] T6 — Front: botón "Restablecer contraseña" en talleres y administradores; selector de modo al
  crear administrador + tests. Ruta: delegada (mismo writer).
- [x] T7 — Verificación real en el stack local (pgTAP, edge, login con la contraseña nueva).

## Checks

`npm run typecheck`, `npm run lint`, `npm test` (PowerShell), tests de la edge identity-admin,
prueba manual/e2e en el stack local.

## Progreso

- T1 y T2 (writer delegado, sin commit). Orden en la edge: `api_authorize_account_provisioning` →
  `createUser` (sin contraseña, sin confirmar) → `api_create_workshop` → `updateUserById(password,
  email_confirm)` → `api_workshops`. Política en `supabase/functions/_shared/password-policy.ts`
  (test que la compara contra `problemaContrasena`). Rollback: `deleteUser` si falla el registro o
  la activación; `cuentas` y `taller_cuentas` caen en cascada, pero la fila de `talleres_moviles`
  no (si falla la activación queda un taller "Sin cuenta", igual que tras eliminar la cuenta).
- Front: `tallerSchema` suma `modoAcceso`, `contrasena` y `repetirContrasena` (valida solo en modo
  contraseña); `workshops.create` envía `password` solo si viene; diálogo con selector de modo.
- RED observado antes de implementar (edge: 6 fallas; front: 3 fallas). Evidencia final:
  vitest focal 19 archivos / 222 tests OK; `npm run typecheck` OK; `npm run lint` sin problemas;
  `npm test` 86 archivos / 864 tests OK.
- T3 (inline, stack local verif con la edge actualizada): contraseña débil → 400 "debe incluir al
  menos una mayúscula"; alta con `Sistema1!` y correo inexistente → 200, `estado_cuenta: activa`;
  login del taller → 200 y `context` = `taller_movil` / `activa`; alta por invitación sigue
  respondiendo 200. Pendiente: probar el diálogo en el navegador; e2e completo no corrido.
- Siguiente paso sugerido: botón "Restablecer contraseña" para talleres con correo inexistente.
- T4–T6 (writer delegado, sin commit). Migración `20261211120000_admin_set_account_password.sql`:
  `api_authorize_account_password_set(target)` (actor Administrador/Súper activo; destino existente;
  nunca la propia; Taller Móvil → ambos roles; administradores → solo Súper; Cliente → prohibido;
  devuelve `{id, rol, estado}`) y `api_record_auth_event` redefinida desde su última versión
  (phase3) para aceptar `account_password_set_by_admin` con las mismas reglas de actor/destino.
  pgTAP `admin_set_account_password.test.sql` (18 asserts) **escrito, sin correr: lo corre el
  parent contra el stack local**.
- Edge `POST accounts/:id/password`: política (400) → `api_authorize_account_password_set` →
  `updateUserById({password, email_confirm:true})` → auditoría `account_password_set_by_admin`
  (exitoso, o fallido + 502 "No se pudo restablecer la contraseña"). `POST accounts/administrators`
  con `password`: política → `api_authorize_admin_account_create` → `createUser` →
  `api_create_admin_account` → `updateUserById` → `api_admin_accounts` (devuelve la fila activa);
  rollback con `deleteUser` igual que talleres.
- Front: `identity.setAccountPassword`, `administrators.create` con `password` opcional,
  `restablecerContrasenaSchema` (la validación de contraseña se comparte con `tallerSchema`),
  diálogo `RestablecerContrasenaDialog` en tarjetas de taller y filas de administradores (oculto en
  la propia fila vía `useAuth().sesion.usuarioId`), selector de modo al crear administrador,
  traducciones nuevas en `errores.ts`.
- RED observado: edge 8 fallas, API 2, esquema 3, errores 4 (el test del panel se escribió después
  de la implementación). Evidencia: vitest focal 19 archivos / 235 tests OK; `npm run typecheck`
  OK; `npm run lint` sin problemas; `npm test` 87 archivos / 884 tests OK.
- T7 (inline, stack local verif): migración aplicada; pgTAP `admin_set_account_password` 18/18 y
  `account_access_security_phase3` 23 sin fallas. Edge real: admin restablece taller pendiente →
  200 y el taller ingresa (`activa`); contraseña débil → 400; admin crea administrador → 403; super
  crea administrador con contraseña → 200 `activa` e ingresa; admin restablece a otro admin → 403;
  super restablece admin → 200 (nueva ingresa, vieja 400); super sobre sí mismo → 403. Se agregó la
  traducción faltante de "Only a Súper administrador can provision administrator accounts".
  `npm test` 87 archivos / 885 tests OK; typecheck y lint OK.
- Pendiente: probar los diálogos en el navegador; e2e completo; sin commit.
- Publicar: `db push` (migración 20261211120000) → deploy `identity-admin` → front.
