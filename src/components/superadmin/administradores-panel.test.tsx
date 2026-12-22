import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

const cuentas = [
  {
    id: "yo",
    email: "yo@example.test",
    nombre: "Sol",
    apellido: "Súper",
    rol: "super_administrador",
    activo: true,
    estado: "activa",
    creado_en: "2026-12-01T00:00:00Z",
  },
  {
    id: "otra",
    email: "otra@example.test",
    nombre: "Ana",
    apellido: "Admin",
    rol: "administrador_regular",
    activo: false,
    estado: "pendiente",
    creado_en: "2026-12-01T00:00:00Z",
  },
]

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useQuery: () => ({ isLoading: false, isError: false, data: cuentas }),
  useMutation: () => ({ isPending: false, mutate: vi.fn() }),
}))
vi.mock("@/lib/auth/auth-provider", () => ({
  useAuth: () => ({ sesion: { usuarioId: "yo" } }),
}))
vi.mock("@/lib/api", () => ({ edgeApi: { identity: { administrators: {} } } }))

import { AdministradoresPanel } from "./administradores-panel"

describe("panel de administradores", () => {
  it("ofrece invitar por correo o definir la contraseña al crear", () => {
    const html = renderToStaticMarkup(createElement(AdministradoresPanel))
    expect(html).toContain("Enviar invitación por correo")
    expect(html).toContain("Definir contraseña ahora")
  })

  it("muestra «Restablecer contraseña» en las demás cuentas, nunca en la propia", () => {
    const html = renderToStaticMarkup(createElement(AdministradoresPanel))
    expect(html.match(/Restablecer contraseña/g)).toHaveLength(1)
    const filaPropia = html.slice(html.indexOf("yo@example.test"), html.indexOf("Ana"))
    expect(filaPropia).not.toContain("Restablecer contraseña")
  })
})
