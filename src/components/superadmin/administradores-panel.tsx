"use client"

import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { KeyRound, Mail } from "lucide-react"
import { toast } from "sonner"

import { edgeApi } from "@/lib/api"
import { identityInvalidations } from "@/lib/api/identity"
import { MarcaObligatoria } from "@/components/common/etiqueta-obligatoria"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import type { AccountDto } from "@/lib/api/contracts"
import { Cargando } from "@/components/common/cargando"
import { SelectNativo } from "@/components/common/select-nativo"
import { RestablecerContrasenaDialog } from "@/components/common/restablecer-contrasena-dialog"
import { useAuth } from "@/lib/auth/auth-provider"
import { AYUDA_CONTRASENA } from "@/lib/domain/rules"
import { restablecerContrasenaSchema } from "@/lib/domain/schemas"

const key = ["edge", "identity", "administrators"] as const

/** Formas de dar acceso a una cuenta de administrador nueva. */
const MODOS_ACCESO = [
  { valor: "invitacion", etiqueta: "Enviar invitación por correo", icono: Mail },
  { valor: "contrasena", etiqueta: "Definir contraseña ahora", icono: KeyRound },
] as const
type ModoAcceso = (typeof MODOS_ACCESO)[number]["valor"]

function estadoLabel(account: AccountDto) {
  if (account.estado === "pendiente") return "Invitación pendiente"
  if (account.estado === "deshabilitada") return "Deshabilitada"
  return "Activa"
}

export function AdministradoresPanel() {
  const client = useQueryClient()
  const { sesion } = useAuth()
  const [email, setEmail] = useState("")
  const [nombre, setNombre] = useState("")
  const [apellido, setApellido] = useState("")
  const [rol, setRol] = useState<"administrador_regular" | "super_administrador">(
    "administrador_regular",
  )
  const [modoAcceso, setModoAcceso] = useState<ModoAcceso>("invitacion")
  const [contrasena, setContrasena] = useState("")
  const [repetirContrasena, setRepetirContrasena] = useState("")
  const [errorContrasena, setErrorContrasena] = useState<{
    contrasena?: string
    repetirContrasena?: string
  }>({})
  const list = useQuery({ queryKey: key, queryFn: edgeApi.identity.administrators.list })
  const refresh = () =>
    Promise.all(identityInvalidations.map((queryKey) => client.invalidateQueries({ queryKey })))

  const create = useMutation({
    mutationFn: async () => {
      const conContrasena = modoAcceso === "contrasena"
      await edgeApi.identity.administrators.create({
        email: email.trim(),
        nombre: nombre.trim(),
        apellido: apellido.trim(),
        rol,
        ...(conContrasena ? { password: contrasena } : {}),
      })
      return { conContrasena }
    },
    onSuccess: async ({ conContrasena }) => {
      toast.success(
        conContrasena
          ? "Cuenta creada. Ya puede ingresar con su correo y contraseña."
          : "Invitación enviada",
      )
      setEmail("")
      setNombre("")
      setApellido("")
      setContrasena("")
      setRepetirContrasena("")
      await refresh()
    },
    onError: () => toast.error("No se pudo crear la cuenta. Revisa los datos e intenta de nuevo."),
  })
  /** En modo contraseña valida la política compartida y la repetición antes de enviar. */
  const enviar = () => {
    if (modoAcceso === "contrasena") {
      const r = restablecerContrasenaSchema.safeParse({ contrasena, repetirContrasena })
      if (!r.success) {
        setErrorContrasena(
          Object.fromEntries(r.error.issues.map((i) => [String(i.path[0]), i.message])),
        )
        return
      }
    }
    setErrorContrasena({})
    create.mutate()
  }
  const setActive = useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) =>
      edgeApi.identity.administrators.setActive(id, active),
    onSuccess: async (_account, variables) => {
      toast.success(variables.active ? "Cuenta reactivada" : "Cuenta deshabilitada")
      await refresh()
    },
    onError: () => toast.error("No se pudo actualizar la cuenta"),
  })
  const remove = useMutation({
    mutationFn: (id: string) => edgeApi.identity.administrators.delete(id),
    onSuccess: async (result) => {
      if (result.audit_logged) toast.success("Cuenta de administrador eliminada")
      else toast.error("La cuenta se eliminó, pero no se pudo registrar la auditoría")
    },
    onError: () => toast.error("No se pudo eliminar la cuenta de administrador"),
    onSettled: refresh,
  })
  const resend = useMutation({
    mutationFn: (id: string) => edgeApi.identity.administrators.resendInvitation(id),
    onSuccess: () => toast.success("Invitación reenviada"),
    onError: () => toast.error("No se pudo reenviar la invitación"),
  })
  const recover = useMutation({
    mutationFn: (id: string) => edgeApi.identity.triggerPasswordRecovery(id),
    onSuccess: () =>
      toast.success("Si la cuenta puede recibir recuperación, se enviará un correo."),
    onError: () => toast.error("No se pudo procesar la solicitud. Intenta de nuevo más tarde."),
  })

  return (
    <main className="space-y-6 p-4 md:p-6">
      <header>
        <h1 className="text-2xl font-semibold">Administradores</h1>
        <p className="text-muted-foreground">
          Crea y administra las cuentas con acceso administrativo.
        </p>
      </header>

      <Card>
        <CardHeader>
          <CardTitle>Nuevo administrador</CardTitle>
          <CardDescription>
            {modoAcceso === "contrasena"
              ? "La cuenta queda activa al instante con este correo y contraseña. No se envía ningún correo."
              : "Se enviará un correo para que la persona configure su acceso."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            className="grid gap-4 md:grid-cols-2"
            onSubmit={(event) => {
              event.preventDefault()
              enviar()
            }}
          >
            <div className="space-y-2">
              <Label htmlFor="admin-email">
                Correo
                <MarcaObligatoria />
              </Label>
              <Input
                id="admin-email"
                type="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="admin-role">Rol</Label>
              <SelectNativo
                id="admin-role"
                value={rol}
                onChange={(event) => setRol(event.target.value as typeof rol)}
              >
                <option value="administrador_regular">Administrador</option>
                <option value="super_administrador">Superadministrador</option>
              </SelectNativo>
            </div>
            <div className="space-y-2">
              <Label htmlFor="admin-name">
                Nombre
                <MarcaObligatoria />
              </Label>
              <Input
                id="admin-name"
                required
                value={nombre}
                onChange={(event) => setNombre(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="admin-lastname">
                Apellido
                <MarcaObligatoria />
              </Label>
              <Input
                id="admin-lastname"
                required
                value={apellido}
                onChange={(event) => setApellido(event.target.value)}
              />
            </div>
            <div className="space-y-2 md:col-span-2">
              <Label id="admin-access-label">
                Acceso de la cuenta
                <MarcaObligatoria />
              </Label>
              <div
                role="radiogroup"
                aria-labelledby="admin-access-label"
                aria-required
                className="grid gap-2 sm:grid-cols-2"
              >
                {MODOS_ACCESO.map((modo) => (
                  <Button
                    key={modo.valor}
                    type="button"
                    role="radio"
                    aria-checked={modoAcceso === modo.valor}
                    variant={modoAcceso === modo.valor ? "default" : "outline"}
                    onClick={() => setModoAcceso(modo.valor)}
                  >
                    <modo.icono />
                    {modo.etiqueta}
                  </Button>
                ))}
              </div>
            </div>
            {modoAcceso === "contrasena" && (
              <>
                <div className="space-y-2">
                  <Label htmlFor="admin-password">
                    Contraseña
                    <MarcaObligatoria />
                  </Label>
                  <Input
                    id="admin-password"
                    type="password"
                    autoComplete="new-password"
                    aria-required
                    aria-invalid={!!errorContrasena.contrasena}
                    value={contrasena}
                    onChange={(event) => setContrasena(event.target.value)}
                  />
                  {errorContrasena.contrasena && (
                    <p role="alert" className="text-sm text-destructive">
                      {errorContrasena.contrasena}
                    </p>
                  )}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="admin-password-repeat">
                    Repetir contraseña
                    <MarcaObligatoria />
                  </Label>
                  <Input
                    id="admin-password-repeat"
                    type="password"
                    autoComplete="new-password"
                    aria-required
                    aria-invalid={!!errorContrasena.repetirContrasena}
                    value={repetirContrasena}
                    onChange={(event) => setRepetirContrasena(event.target.value)}
                  />
                  {errorContrasena.repetirContrasena && (
                    <p role="alert" className="text-sm text-destructive">
                      {errorContrasena.repetirContrasena}
                    </p>
                  )}
                </div>
                <p className="text-xs text-muted-foreground md:col-span-2">{AYUDA_CONTRASENA}</p>
              </>
            )}
            <div className="md:col-span-2">
              <Button type="submit" className="w-full sm:w-auto" disabled={create.isPending}>
                {create.isPending
                  ? "Guardando…"
                  : modoAcceso === "contrasena"
                    ? "Crear cuenta"
                    : "Enviar invitación"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Cuentas administrativas</CardTitle>
          <CardDescription>
            Las cuentas pendientes aún no han terminado de configurar el acceso.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {list.isLoading ? (
            <Cargando texto="Cargando cuentas…" />
          ) : list.isError ? (
            <div className="space-y-3">
              <p role="alert">No se pudieron cargar las cuentas.</p>
              <Button variant="outline" onClick={() => void list.refetch()}>
                Reintentar
              </Button>
            </div>
          ) : !list.data?.length ? (
            <p className="text-sm text-muted-foreground">Todavía no hay cuentas administrativas.</p>
          ) : (
            <div className="space-y-3">
              {list.data.map((account) => (
                <section
                  key={account.id}
                  className="flex flex-col justify-between gap-3 rounded-lg border p-4 md:flex-row md:items-center"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-medium">
                        {account.nombre} {account.apellido}
                      </p>
                      <Badge variant={account.estado === "activa" ? "default" : "secondary"}>
                        {estadoLabel(account)}
                      </Badge>
                      <Badge variant="outline">
                        {account.rol === "super_administrador"
                          ? "Superadministrador"
                          : "Administrador"}
                      </Badge>
                    </div>
                    <p className="text-sm break-all text-muted-foreground">{account.email}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {account.estado === "pendiente" && (
                      <Button
                        variant="outline"
                        disabled={resend.isPending}
                        onClick={() => resend.mutate(account.id)}
                      >
                        Reenviar invitación
                      </Button>
                    )}
                    {account.estado === "activa" && (
                      <Button
                        variant="outline"
                        disabled={recover.isPending}
                        onClick={() => recover.mutate(account.id)}
                      >
                        Enviar recuperación de contraseña
                      </Button>
                    )}
                    {account.id !== sesion?.usuarioId && (
                      <RestablecerContrasenaDialog
                        cuentaId={account.id}
                        nombre={`${account.nombre} ${account.apellido}`.trim() || account.email}
                        pendiente={account.estado === "pendiente"}
                        invalidar={[...identityInvalidations]}
                        trigger={<Button variant="outline">Restablecer contraseña</Button>}
                      />
                    )}
                    {account.estado !== "pendiente" && (
                      <Button
                        variant="outline"
                        disabled={setActive.isPending}
                        onClick={() =>
                          setActive.mutate({ id: account.id, active: account.estado !== "activa" })
                        }
                      >
                        {account.estado === "activa" ? "Deshabilitar" : "Reactivar"}
                      </Button>
                    )}
                    <Button
                      variant="destructive"
                      disabled={remove.isPending}
                      onClick={() => {
                        if (
                          window.confirm(
                            `¿Eliminar permanentemente la cuenta de ${account.nombre} ${account.apellido} (${account.email})? Esta acción no se puede deshacer.`,
                          )
                        )
                          remove.mutate(account.id)
                      }}
                    >
                      Eliminar cuenta
                    </Button>
                  </div>
                </section>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </main>
  )
}
