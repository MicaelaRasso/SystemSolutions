"use client"

import { zodResolver } from "@hookform/resolvers/zod"
import { Check, KeyRound, Mail, Pencil, Plus, Tablet, Trash2, Truck, UserPlus } from "lucide-react"
import { Controller, useForm } from "react-hook-form"
import { toast } from "sonner"

import { EstadoActivoBadge } from "@/components/certificados/badges"
import { EtiquetaCampo } from "@/components/common/etiqueta-obligatoria"
import { CampoTexto, FormDialog, PieFormulario } from "@/components/common/form-dialog"
import { RestablecerContrasenaDialog } from "@/components/common/restablecer-contrasena-dialog"
import { EmptyState, ErrorState } from "@/components/common/states"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { Input } from "@/components/ui/input"
import { edgeApi } from "@/lib/api"
import { COLORES_TALLER } from "@/lib/domain/catalogos"
import { tallerSchema, type TallerInput } from "@/lib/domain/schemas"
import { qk, useServiceMutation, useTalleres } from "@/lib/hooks/queries"
import { services, type TallerConCuenta } from "@/lib/services"
import { cn } from "@/lib/utils"

import { CrearCuentaTallerDialog } from "./crear-cuenta-taller-dialog"
import { CamposAccesoTaller } from "./taller-acceso-campos"

/** Invalida talleres y todo lo que muestra su nombre o color. */
const INVALIDAR = [qk.talleres(), ["tareas"], ["tarea"], ["usuarios"]]

/** Cuentas de taller móvil (RF-04): una por equipo de trabajo / tablet, activas en simultáneo. */
export function TalleresPanel() {
  const { data, isPending, isError, error, refetch } = useTalleres()
  const activar = useServiceMutation(
    ({ id, activo }: { id: string; activo: boolean }) => services.talleres.update(id, { activo }),
    { invalidar: INVALIDAR },
  )
  const recuperar = useServiceMutation(
    (id: string) => edgeApi.identity.triggerPasswordRecovery(id),
    {
      exito: "Solicitud de recuperación enviada",
    },
  )
  const reenviar = useServiceMutation(
    (id: string) => edgeApi.identity.administrators.resendInvitation(id),
    {
      exito: "Invitación reenviada",
    },
  )
  const eliminarCuenta = useServiceMutation(
    (id: string) => edgeApi.identity.mobileWorkshops.deleteAccount(id),
    { invalidar: INVALIDAR },
  )
  const eliminarTaller = useServiceMutation((id: string) => services.talleres.delete(id), {
    exito: "Taller eliminado",
    invalidar: INVALIDAR,
  })

  if (isError) return <ErrorState error={error} onRetry={() => refetch()} />

  const nuevo = (
    <TallerDialog
      usados={data?.map((t) => t.color) ?? []}
      trigger={
        <Button>
          <Plus />
          Nuevo taller
        </Button>
      }
    />
  )

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted-foreground">
          Cada taller móvil tiene una cuenta compartida por su equipo, con la que se ingresa desde
          la tablet de campo. Quién integra el taller cada día se define en el Cronograma.
        </p>
        {nuevo}
      </div>

      {isPending ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-36" />
          ))}
        </div>
      ) : data.length === 0 ? (
        <EmptyState icono={Truck} titulo="Todavía no hay talleres móviles" accion={nuevo} />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {data.map((t) => (
            <Card key={t.id} className={cn(!t.activo && "opacity-70")}>
              <CardHeader className="flex flex-row items-start justify-between gap-2">
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className="flex size-9 items-center justify-center rounded-lg text-white"
                    style={{ backgroundColor: t.color }}
                    aria-hidden
                  >
                    <Truck className="size-5" />
                  </span>
                  <div className="min-w-0">
                    <CardTitle className="text-base break-words">{t.nombre}</CardTitle>
                    <EstadoActivoBadge activo={t.activo} />
                  </div>
                </div>
                <TallerDialog
                  taller={t}
                  usados={data.filter((x) => x.id !== t.id).map((x) => x.color)}
                  trigger={
                    <Button variant="ghost" size="icon" aria-label={`Editar ${t.nombre}`}>
                      <Pencil />
                    </Button>
                  }
                />
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex items-center gap-2 text-sm">
                  <Tablet className="size-4 text-muted-foreground" />
                  <span className="truncate">{t.email || "Sin cuenta"}</span>
                </div>
                <div className="flex items-center gap-2">
                  <Switch
                    id={`activo-${t.id}`}
                    checked={t.activo}
                    disabled={activar.isPending || !t.usuarioId}
                    onCheckedChange={(activo) => activar.mutate({ id: t.id, activo })}
                  />
                  <label htmlFor={`activo-${t.id}`} className="text-sm">
                    {!t.usuarioId
                      ? "Creá una cuenta de acceso para activarlo"
                      : t.activo
                        ? "Puede ingresar desde la tablet"
                        : "Cuenta deshabilitada"}
                  </label>
                </div>
                {t.usuarioId && t.estadoCuenta === "pendiente" && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={reenviar.isPending}
                    onClick={() => reenviar.mutate(t.usuarioId)}
                  >
                    <Mail />
                    Reenviar invitación
                  </Button>
                )}
                {t.usuarioId && t.estadoCuenta === "activa" && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={recuperar.isPending}
                    onClick={() => recuperar.mutate(t.usuarioId)}
                  >
                    <Mail />
                    Enviar recuperación
                  </Button>
                )}
                {t.usuarioId && (
                  <RestablecerContrasenaDialog
                    cuentaId={t.usuarioId}
                    nombre={t.nombre}
                    pendiente={t.estadoCuenta === "pendiente"}
                    invalidar={INVALIDAR}
                    trigger={
                      <Button variant="outline" size="sm">
                        <KeyRound />
                        Restablecer contraseña
                      </Button>
                    }
                  />
                )}
                {t.usuarioId && (
                  <Button
                    variant="destructive"
                    size="sm"
                    disabled={eliminarCuenta.isPending}
                    onClick={() => {
                      if (
                        window.confirm(
                          `¿Eliminar la Cuenta de ${t.nombre} (${t.email})? El acceso se borrará y se conservará el historial del Taller.`,
                        )
                      )
                        eliminarCuenta.mutate(t.id, {
                          onSuccess: (result) => {
                            if (result.audit_logged)
                              toast.success(
                                "Cuenta eliminada. Se conservó el historial del Taller Móvil.",
                              )
                            else
                              toast.error(
                                "Cuenta eliminada, pero no se pudo registrar la auditoría.",
                              )
                          },
                        })
                    }}
                  >
                    <Trash2 />
                    Eliminar cuenta
                  </Button>
                )}
                {!t.usuarioId && (
                  <CrearCuentaTallerDialog
                    taller={t}
                    invalidar={INVALIDAR}
                    trigger={
                      <Button variant="outline" size="sm">
                        <UserPlus />
                        Crear cuenta de acceso
                      </Button>
                    }
                  />
                )}
                {!t.usuarioId && (
                  <Button
                    variant="destructive"
                    size="sm"
                    disabled={eliminarTaller.isPending}
                    onClick={() => {
                      if (
                        window.confirm(
                          `¿Eliminar el taller ${t.nombre}? Esta acción no se puede deshacer.`,
                        )
                      )
                        eliminarTaller.mutate(t.id)
                    }}
                  >
                    <Trash2 />
                    Eliminar taller
                  </Button>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}

function TallerDialog({
  taller,
  usados,
  trigger,
}: {
  taller?: TallerConCuenta
  usados: string[]
  trigger: React.ReactNode
}) {
  return (
    <FormDialog
      trigger={trigger}
      titulo={taller ? `Editar ${taller.nombre}` : "Nuevo taller móvil"}
      descripcion={taller ? undefined : "Se crea una cuenta de acceso para la tablet."}
    >
      {(cerrar) => <TallerForm taller={taller} usados={usados} cerrar={cerrar} />}
    </FormDialog>
  )
}

function TallerForm({
  taller,
  usados,
  cerrar,
}: {
  taller?: TallerConCuenta
  usados: string[]
  cerrar: () => void
}) {
  const libre = COLORES_TALLER.find((c) => !usados.includes(c)) ?? COLORES_TALLER[0]
  const form = useForm<TallerInput>({
    resolver: zodResolver(tallerSchema),
    defaultValues: {
      nombre: taller?.nombre ?? "",
      email: taller?.email ?? "",
      color: taller?.color ?? libre,
      activo: taller?.activo ?? true,
      modoAcceso: "invitacion",
      contrasena: "",
      repetirContrasena: "",
    },
  })
  const guardar = useServiceMutation(
    async (data: TallerInput) => {
      if (!taller) {
        const conContrasena = data.modoAcceso === "contrasena"
        await services.talleres.create({
          nombre: data.nombre,
          color: data.color,
          email: data.email,
          ...(conContrasena ? { password: data.contrasena } : {}),
        })
        return { emailChanged: false, conContrasena }
      }
      await services.talleres.update(taller.id, {
        nombre: data.nombre,
        color: data.color,
        activo: data.activo,
      })
      const emailChanged = data.email.trim().toLowerCase() !== taller.email.trim().toLowerCase()
      if (emailChanged) {
        if (!taller.usuarioId) throw new Error("Este Taller no tiene una Cuenta de acceso")
        await edgeApi.identity.mobileWorkshops.changeEmail(taller.id, data.email.trim())
      }
      return { emailChanged, conContrasena: false }
    },
    { invalidar: INVALIDAR },
  )

  return (
    <form
      noValidate
      onSubmit={form.handleSubmit((d) =>
        guardar.mutate(d, {
          onSuccess: (result) => {
            toast.success(
              result.emailChanged
                ? "Correo del taller actualizado. La tablet tiene que volver a ingresar con el correo nuevo."
                : taller
                  ? "Taller actualizado"
                  : result.conContrasena
                    ? "Taller creado. Ya puede ingresar con su correo y contraseña."
                    : "Taller creado. Enviamos la invitación por correo.",
            )
            cerrar()
          },
        }),
      )}
    >
      <FieldGroup>
        <CampoTexto
          form={form}
          name="nombre"
          label="Nombre"
          requerido
          placeholder="Taller Móvil 4"
          autoFocus
        />
        {taller ? (
          <Field>
            <EtiquetaCampo htmlFor="taller-email" requerido={!!taller.usuarioId}>
              Email de la cuenta
            </EtiquetaCampo>
            <Input
              id="taller-email"
              type="email"
              disabled={!taller.usuarioId}
              aria-required={!!taller.usuarioId || undefined}
              {...form.register("email")}
            />
            <FieldDescription>
              {taller.usuarioId
                ? "El cambio se aplica al instante y cierra la sesión abierta en la tablet."
                : "Este Taller no tiene una Cuenta de acceso activa para cambiar el correo."}
            </FieldDescription>
          </Field>
        ) : (
          <CampoTexto
            form={form}
            name="email"
            label="Email de la cuenta"
            requerido
            type="email"
            placeholder="taller4@systemsrl.com.ar"
          />
        )}
        {!taller && <CamposAccesoTaller form={form} />}
        <Controller
          control={form.control}
          name="color"
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <EtiquetaCampo requerido>Color en agenda y cronograma</EtiquetaCampo>
              <div
                role="radiogroup"
                aria-label="Color"
                aria-required
                className="flex flex-wrap gap-2 pointer-coarse:gap-3"
              >
                {COLORES_TALLER.map((c) => {
                  const elegido = field.value === c
                  const ocupado = usados.includes(c)
                  return (
                    <button
                      key={c}
                      type="button"
                      role="radio"
                      aria-checked={elegido}
                      aria-label={`Color ${c}${ocupado ? " (usado por otro taller)" : ""}`}
                      onClick={() => field.onChange(c)}
                      className={cn(
                        "flex size-8 items-center justify-center rounded-full ring-offset-2 ring-offset-background transition pointer-coarse:size-11",
                        elegido && "ring-2 ring-foreground",
                        ocupado && !elegido && "opacity-40",
                      )}
                      style={{ backgroundColor: c }}
                    >
                      {elegido && <Check className="size-4 text-white" />}
                    </button>
                  )
                })}
              </div>
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />
        {taller && (
          <Controller
            control={form.control}
            name="activo"
            render={({ field }) => (
              <Field orientation="horizontal">
                <Switch
                  id="taller-activo"
                  checked={field.value}
                  disabled={!taller?.usuarioId}
                  onCheckedChange={field.onChange}
                />
                <FieldContent>
                  <FieldLabel htmlFor="taller-activo">Taller activo</FieldLabel>
                  <FieldDescription>
                    {taller?.usuarioId
                      ? "Si se desactiva, su cuenta no puede ingresar y deja de ofrecerse al asignar tareas."
                      : "Creá una cuenta de acceso para activarlo."}
                  </FieldDescription>
                </FieldContent>
              </Field>
            )}
          />
        )}
        <PieFormulario pendiente={guardar.isPending} cerrar={cerrar} crear={!taller} />
      </FieldGroup>
    </form>
  )
}
