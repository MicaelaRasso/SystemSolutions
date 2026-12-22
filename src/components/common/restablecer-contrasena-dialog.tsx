"use client"

import { zodResolver } from "@hookform/resolvers/zod"
import type { QueryKey } from "@tanstack/react-query"
import { useForm } from "react-hook-form"

import { CampoTexto, FormDialog, PieFormulario } from "@/components/common/form-dialog"
import { FieldGroup } from "@/components/ui/field"
import { edgeApi } from "@/lib/api"
import { AYUDA_CONTRASENA } from "@/lib/domain/rules"
import { restablecerContrasenaSchema, type RestablecerContrasenaInput } from "@/lib/domain/schemas"
import { useServiceMutation } from "@/lib/hooks/queries"

/**
 * Un administrador define la contraseña de otra cuenta (Taller Móvil o administrador) sin enviar
 * correo. Si la cuenta estaba pendiente de invitación, también queda activa.
 */
export function RestablecerContrasenaDialog({
  cuentaId,
  nombre,
  pendiente = false,
  invalidar = [],
  trigger,
}: {
  cuentaId: string
  /** Nombre visible de la cuenta, para el título. */
  nombre: string
  /** La cuenta todavía no aceptó la invitación. */
  pendiente?: boolean
  invalidar?: QueryKey[]
  trigger: React.ReactNode
}) {
  return (
    <FormDialog
      trigger={trigger}
      titulo={`Restablecer contraseña de ${nombre}`}
      descripcion={`La persona va a poder ingresar con esta contraseña. Comunicásela por un medio seguro.${pendiente ? " La cuenta queda activa." : ""}`}
    >
      {(cerrar) => (
        <RestablecerContrasenaForm cuentaId={cuentaId} invalidar={invalidar} cerrar={cerrar} />
      )}
    </FormDialog>
  )
}

function RestablecerContrasenaForm({
  cuentaId,
  invalidar,
  cerrar,
}: {
  cuentaId: string
  invalidar: QueryKey[]
  cerrar: () => void
}) {
  const form = useForm<RestablecerContrasenaInput>({
    resolver: zodResolver(restablecerContrasenaSchema),
    defaultValues: { contrasena: "", repetirContrasena: "" },
  })
  const guardar = useServiceMutation(
    (data: RestablecerContrasenaInput) =>
      edgeApi.identity.setAccountPassword(cuentaId, data.contrasena),
    { exito: "Contraseña restablecida", invalidar },
  )

  return (
    <form
      noValidate
      onSubmit={form.handleSubmit((d) => guardar.mutate(d, { onSuccess: () => cerrar() }))}
    >
      <FieldGroup>
        <CampoTexto
          form={form}
          name="contrasena"
          label="Contraseña nueva"
          requerido
          type="password"
          autoComplete="new-password"
          autoFocus
        />
        <CampoTexto
          form={form}
          name="repetirContrasena"
          label="Repetir contraseña"
          requerido
          type="password"
          autoComplete="new-password"
        />
        <p className="text-xs text-muted-foreground">{AYUDA_CONTRASENA}</p>
        <PieFormulario pendiente={guardar.isPending} cerrar={cerrar} crear={false} />
      </FieldGroup>
    </form>
  )
}
