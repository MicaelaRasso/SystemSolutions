"use client"

import { useRouter } from "next/navigation"
import { useEffect, useState } from "react"

import { EtiquetaCampo } from "@/components/common/etiqueta-obligatoria"
import { Button } from "@/components/ui/button"
import { Field, FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { AYUDA_CONTRASENA, LARGO_MINIMO_CONTRASENA, problemaContrasena } from "@/lib/domain/rules"
import { browserSupabase } from "@/lib/services/edge-transport"

export function SetupPasswordForm({ invitationUserId }: { invitationUserId: string | null }) {
  const router = useRouter()
  const [sessionMatches, setSessionMatches] = useState<boolean | null>(null)
  // Sin invitación no hay nada que consultar: se deriva en el render en lugar de fijarlo en un efecto.
  const hasInvitationSession = invitationUserId ? sessionMatches : false
  const [password, setPassword] = useState("")
  const [confirmation, setConfirmation] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  useEffect(() => {
    if (!invitationUserId) return
    void browserSupabase().auth.getSession().then(({ data, error: sessionError }) => {
      setSessionMatches(!sessionError && data.session?.user.id === invitationUserId)
    })
  }, [invitationUserId])

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)

    const problema = problemaContrasena(password)
    if (problema) {
      setError(problema)
      return
    }
    if (password !== confirmation) {
      setError("Las contraseñas no coinciden.")
      return
    }

    setIsSubmitting(true)
    try {
      const client = browserSupabase()
      const { data, error: userError } = await client.auth.getUser()
      if (userError || data.user?.id !== invitationUserId)
        throw new Error("La sesión no corresponde a la invitación")
      const { error: updateError } = await client.auth.updateUser({ password })
      if (updateError) throw updateError
      await fetch("/api/auth/invitation-setup", { method: "DELETE" }).catch(() => undefined)
    } catch {
      setError("No se pudo configurar la contraseña. Pedí un nuevo enlace de invitación.")
      setIsSubmitting(false)
      return
    }

    window.location.replace("/")
  }

  if (hasInvitationSession === null) {
    return <p className="text-sm text-muted-foreground" role="status">Verificando el enlace…</p>
  }

  if (!hasInvitationSession) {
    return (
      <div className="space-y-4">
        <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" role="alert">
          Esta sesión no corresponde a una invitación de cuenta nueva. Abrí el enlace más reciente o pedí que te envíen uno nuevo.
        </p>
        <Button type="button" variant="outline" onClick={() => router.replace("/login")}>
          Ir a ingresar
        </Button>
      </div>
    )
  }

  return (
    <form onSubmit={onSubmit} noValidate>
      <FieldGroup>
        {error && (
          <p className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive" role="alert">
            {error}
          </p>
        )}
        <Field>
          <EtiquetaCampo htmlFor="new-password" requerido>
            Contraseña nueva
          </EtiquetaCampo>
          <Input
            id="new-password"
            type="password"
            autoComplete="new-password"
            minLength={LARGO_MINIMO_CONTRASENA}
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
          <p className="text-xs text-muted-foreground">{AYUDA_CONTRASENA}</p>
        </Field>
        <Field>
          <EtiquetaCampo htmlFor="confirm-password" requerido>
            Repetir contraseña
          </EtiquetaCampo>
          <Input
            id="confirm-password"
            type="password"
            autoComplete="new-password"
            minLength={LARGO_MINIMO_CONTRASENA}
            required
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
          />
        </Field>
        <Button type="submit" size="lg" disabled={isSubmitting}>
          {isSubmitting ? "Guardando…" : "Activar cuenta"}
        </Button>
      </FieldGroup>
    </form>
  )
}
