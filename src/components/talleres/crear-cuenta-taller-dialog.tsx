"use client"

import { zodResolver } from "@hookform/resolvers/zod"
import type { QueryKey } from "@tanstack/react-query"
import { useForm } from "react-hook-form"
import { toast } from "sonner"

import { CampoTexto, FormDialog, PieFormulario } from "@/components/common/form-dialog"
import { FieldGroup } from "@/components/ui/field"
import { cuentaTallerSchema, type CuentaTallerInput } from "@/lib/domain/schemas"
import { useServiceMutation } from "@/lib/hooks/queries"
import { services, type TallerConCuenta } from "@/lib/services"

import { CamposAccesoTaller } from "./taller-acceso-campos"

/** Mensaje de éxito según cómo se dio el acceso a la cuenta. */
export function mensajeCuentaCreada(conContrasena: boolean) {
  return conContrasena
    ? "Cuenta creada y taller activado. Ya puede ingresar con su correo y contraseña."
    : "Cuenta creada y taller activado. Enviamos la invitación por correo."
}

/** Agrega la cuenta de acceso a un Taller Móvil que no tiene; al crearla, el taller se activa. */
export function CrearCuentaTallerDialog({
  taller,
  invalidar,
  trigger,
}: {
  taller: TallerConCuenta
  invalidar: QueryKey[]
  trigger: React.ReactNode
}) {
  return (
    <FormDialog
      trigger={trigger}
      titulo={`Crear cuenta de acceso para ${taller.nombre}`}
      descripcion="La tablet ingresa con esta cuenta. Al crearla, el taller queda activo."
    >
      {(cerrar) => <CrearCuentaTallerForm taller={taller} invalidar={invalidar} cerrar={cerrar} />}
    </FormDialog>
  )
}

function CrearCuentaTallerForm({
  taller,
  invalidar,
  cerrar,
}: {
  taller: TallerConCuenta
  invalidar: QueryKey[]
  cerrar: () => void
}) {
  const form = useForm<CuentaTallerInput>({
    resolver: zodResolver(cuentaTallerSchema),
    defaultValues: { email: "", modoAcceso: "invitacion", contrasena: "", repetirContrasena: "" },
  })
  const crear = useServiceMutation(
    async (data: CuentaTallerInput) => {
      const conContrasena = data.modoAcceso === "contrasena"
      await services.talleres.attachAccount(taller.id, {
        email: data.email,
        ...(conContrasena ? { password: data.contrasena } : {}),
      })
      return conContrasena
    },
    { invalidar },
  )

  return (
    <form
      noValidate
      onSubmit={form.handleSubmit((d) =>
        crear.mutate(d, {
          onSuccess: (conContrasena) => {
            toast.success(mensajeCuentaCreada(conContrasena))
            cerrar()
          },
        }),
      )}
    >
      <FieldGroup>
        <CampoTexto
          form={form}
          name="email"
          label="Email de la cuenta"
          requerido
          type="email"
          placeholder="taller4@systemsrl.com.ar"
          autoFocus
        />
        <CamposAccesoTaller form={form} />
        <PieFormulario pendiente={crear.isPending} cerrar={cerrar} crear />
      </FieldGroup>
    </form>
  )
}
