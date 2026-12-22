import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

const talleres = [
  {
    id: "con-cuenta",
    nombre: "Taller Uno",
    color: "#2563eb",
    activo: true,
    usuarioId: "cuenta-1",
    email: "uno@example.test",
    estadoCuenta: "activa",
  },
  {
    id: "sin-cuenta",
    nombre: "Taller Dos",
    color: "#16a34a",
    activo: false,
    usuarioId: "",
    email: "",
    estadoCuenta: null,
  },
]

vi.mock("@/lib/hooks/queries", () => ({
  qk: { talleres: () => ["talleres"] },
  useTalleres: () => ({ data: talleres, isPending: false, isError: false }),
  useServiceMutation: () => ({ isPending: false, mutate: vi.fn() }),
}))
vi.mock("@/lib/services", () => ({ services: { talleres: {} } }))
vi.mock("@/lib/api", () => ({ edgeApi: { identity: { mobileWorkshops: {} } } }))
vi.mock("@/components/common/restablecer-contrasena-dialog", () => ({
  RestablecerContrasenaDialog: ({ trigger }: { trigger: React.ReactNode }) => trigger,
}))

import { mensajeCuentaCreada } from "./crear-cuenta-taller-dialog"
import { TalleresPanel } from "./talleres-panel"

const tarjeta = (html: string, desde: string, hasta?: string) =>
  html.slice(html.indexOf(desde), hasta ? html.indexOf(hasta) : undefined)

describe("panel de talleres móviles", () => {
  it("ofrece crear la cuenta y eliminar solo en el taller sin cuenta", () => {
    const html = renderToStaticMarkup(createElement(TalleresPanel))
    const sinCuenta = tarjeta(html, "Taller Dos")
    const conCuenta = tarjeta(html, "Taller Uno", "Taller Dos")

    expect(sinCuenta).toContain("Crear cuenta de acceso")
    expect(sinCuenta).toContain("Eliminar taller")
    expect(sinCuenta).toContain("Creá una cuenta de acceso para activarlo")
    expect(conCuenta).not.toContain("Crear cuenta de acceso")
    expect(conCuenta).not.toContain("Eliminar taller")
    expect(conCuenta).toContain("Eliminar cuenta")
  })

  it("deja deshabilitado el switch del taller sin cuenta", () => {
    const html = renderToStaticMarkup(createElement(TalleresPanel))
    const sinCuenta = tarjeta(html, "Taller Dos")
    const control = sinCuenta.match(/<button[^>]*id="activo-sin-cuenta"[^>]*>/)?.[0]
    expect(control).toContain("disabled")
  })

  it("el mensaje de éxito depende del modo de acceso", () => {
    expect(mensajeCuentaCreada(true)).toContain("correo y contraseña")
    expect(mensajeCuentaCreada(false)).toContain("invitación")
  })
})
