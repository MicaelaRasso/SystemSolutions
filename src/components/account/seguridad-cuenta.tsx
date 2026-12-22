"use client"

import { useEffect, useState } from "react"

import { edgeApi } from "@/lib/api"
import { AYUDA_CONTRASENA, LARGO_MINIMO_CONTRASENA, problemaContrasena } from "@/lib/domain/rules"
import { browserSupabase } from "@/lib/services/edge-transport"
import { MarcaObligatoria } from "@/components/common/etiqueta-obligatoria"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

export function SeguridadCuenta({ verificationStatus }: { verificationStatus: string | null }) {
  const [currentEmail, setCurrentEmail] = useState<string | null>(null)
  const [email, setEmail] = useState("")
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void browserSupabase()
      .auth.getUser()
      .then(({ data, error: userError }) => {
        if (!userError) {
          setCurrentEmail(data.user?.email ?? null)
          setEmail(data.user?.email ?? "")
        }
        setLoading(false)
      })
  }, [])

  async function requestChange(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setMessage(null)
    setError(null)
    if (!email.trim() || !/^\S+@\S+\.\S+$/.test(email.trim())) {
      setError("Ingresá un email válido.")
      return
    }
    if (email.trim().toLowerCase() === currentEmail?.toLowerCase()) {
      setError("Ingresá un email distinto al actual.")
      return
    }

    setSubmitting(true)
    try {
      await edgeApi.identity.requestEmailChange(email, `${window.location.origin}/cuenta/seguridad`)
      setMessage(
        "Enviamos enlaces de verificación al email actual y al nuevo. Confirmá ambos para completar el cambio.",
      )
    } catch {
      setError("No se pudo iniciar el cambio. Revisá el email e intentá nuevamente.")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="mx-auto w-full max-w-2xl space-y-6">
      <header>
        <h1 className="text-2xl font-semibold">Seguridad de la cuenta</h1>
        <p className="text-sm text-muted-foreground">
          Administrá el email de acceso y la contraseña. Si olvidaste la contraseña, usá
          &quot;Olvidé mi contraseña&quot; en la pantalla de ingreso.
        </p>
      </header>
      <CambiarContrasena email={currentEmail} cargando={loading} />
      <Card>
        <CardHeader>
          <CardTitle>Cambiar email de la cuenta</CardTitle>
          <CardDescription>
            Para proteger la cuenta, el nuevo email debe verificarse antes de que se aplique el
            cambio.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {currentEmail && (
            <p className="mb-4 text-sm text-muted-foreground">
              Email actual:{" "}
              <span className="font-medium break-all text-foreground">{currentEmail}</span>
            </p>
          )}
          <form className="space-y-4" onSubmit={(event) => void requestChange(event)}>
            <div className="space-y-2">
              <Label htmlFor="account-email">
                Nuevo email
                <MarcaObligatoria />
              </Label>
              <Input
                id="account-email"
                type="email"
                autoComplete="email"
                required
                disabled={loading || submitting}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </div>
            {message && (
              <p role="status" className="text-sm text-green-700">
                {message}
              </p>
            )}
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            {verificationStatus === "verified" && (
              <p role="status" className="text-sm text-green-700">
                Se procesó el enlace de verificación. Si recibiste un segundo enlace en el email
                actual, confirmalo para completar el cambio.
              </p>
            )}
            {verificationStatus === "invalid" && (
              <p role="alert" className="text-sm text-destructive">
                El enlace de cambio de email venció o ya fue usado. Iniciá una nueva solicitud.
              </p>
            )}
            <Button type="submit" disabled={loading || submitting || !currentEmail}>
              {submitting ? "Enviando verificación…" : "Solicitar cambio de email"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}

function CambiarContrasena({ email, cargando }: { email: string | null; cargando: boolean }) {
  const [actual, setActual] = useState("")
  const [nueva, setNueva] = useState("")
  const [repetida, setRepetida] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function cambiar(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setMessage(null)
    setError(null)
    if (!email) return
    if (!actual) {
      setError("Ingresá tu contraseña actual.")
      return
    }
    const problema = problemaContrasena(nueva)
    if (problema) {
      setError(problema)
      return
    }
    if (nueva !== repetida) {
      setError("Las contraseñas nuevas no coinciden.")
      return
    }
    if (nueva === actual) {
      setError("La contraseña nueva debe ser distinta a la actual.")
      return
    }

    setSubmitting(true)
    try {
      await edgeApi.identity.changePassword(email, actual, nueva)
      setActual("")
      setNueva("")
      setRepetida("")
      setMessage("Contraseña actualizada. Usala la próxima vez que ingreses.")
    } catch (err) {
      setError(err instanceof Error ? `${err.message}.` : "No se pudo actualizar la contraseña.")
    } finally {
      setSubmitting(false)
    }
  }

  const deshabilitado = cargando || submitting || !email

  return (
    <Card>
      <CardHeader>
        <CardTitle>Cambiar contraseña</CardTitle>
        <CardDescription>
          Para confirmar que sos vos, ingresá primero tu contraseña actual.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form className="space-y-4" onSubmit={(event) => void cambiar(event)}>
          <div className="space-y-2">
            <Label htmlFor="current-password">
              Contraseña actual
              <MarcaObligatoria />
            </Label>
            <Input
              id="current-password"
              type="password"
              autoComplete="current-password"
              required
              disabled={deshabilitado}
              value={actual}
              onChange={(event) => setActual(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="new-account-password">
              Contraseña nueva
              <MarcaObligatoria />
            </Label>
            <Input
              id="new-account-password"
              type="password"
              autoComplete="new-password"
              minLength={LARGO_MINIMO_CONTRASENA}
              required
              disabled={deshabilitado}
              value={nueva}
              onChange={(event) => setNueva(event.target.value)}
            />
            <p className="text-xs text-muted-foreground">{AYUDA_CONTRASENA}</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="repeat-account-password">
              Repetir contraseña nueva
              <MarcaObligatoria />
            </Label>
            <Input
              id="repeat-account-password"
              type="password"
              autoComplete="new-password"
              minLength={LARGO_MINIMO_CONTRASENA}
              required
              disabled={deshabilitado}
              value={repetida}
              onChange={(event) => setRepetida(event.target.value)}
            />
          </div>
          {message && (
            <p role="status" className="text-sm text-green-700">
              {message}
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <Button type="submit" disabled={deshabilitado}>
            {submitting ? "Guardando…" : "Cambiar contraseña"}
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}
