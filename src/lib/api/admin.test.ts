import { describe, expect, it, vi } from "vitest"

import { createAdminApi } from "./admin"
import type { EdgeAccessClient } from "../services/edge"

const clientDto = {
  id: "cliente-1",
  razon_social: "Cliente Uno",
  cuit: "",
  contacto: "",
  telefono: "",
  email: "",
  direccion: "",
  logo_url: "https://storage.test/signed-logo",
  aviso_vencimiento: true,
  activo: true,
  creado_en: "2026-09-30T00:00:00Z",
  yacimientos: 0,
  valvulas: 0,
  usuarios: 1,
}

describe("Cliente logo API mapping", () => {
  it("passes the signed logo URL to existing logo consumers", async () => {
    const request = vi.fn().mockResolvedValue(clientDto)
    const api = createAdminApi({ request } as unknown as EdgeAccessClient)

    await expect(api.clients.get("cliente-1")).resolves.toMatchObject({
      id: "cliente-1",
      logoUrl: "https://storage.test/signed-logo",
    })
  })

  it("P8: serves a logo signed with the internal local Storage host from the public Supabase URL", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:55321")
    try {
      const local = {
        ...clientDto,
        logo_url: "http://kong:8000/storage/v1/object/sign/client-logos/clients/c1/logo.png?token=t",
      }
      const request = vi.fn().mockResolvedValueOnce(local).mockResolvedValueOnce([local])
      const api = createAdminApi({ request } as unknown as EdgeAccessClient)

      await expect(api.clients.get("cliente-1")).resolves.toMatchObject({
        logoUrl: "http://127.0.0.1:55321/storage/v1/object/sign/client-logos/clients/c1/logo.png?token=t",
      })
      const [fila] = await api.clients.list()
      expect(fila.logoUrl).toBe(
        "http://127.0.0.1:55321/storage/v1/object/sign/client-logos/clients/c1/logo.png?token=t",
      )
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it("removes a logo through the Edge asset route", async () => {
    const request = vi.fn().mockResolvedValue(clientDto)
    const api = createAdminApi({ request } as unknown as EdgeAccessClient)

    await api.clients.setLogo("cliente-1", null)

    expect(request).toHaveBeenCalledWith("clients/cliente-1/logo", expect.anything(), {
      method: "DELETE",
    })
  })
})

describe("Cuenta lifecycle mapping", () => {
  it("preserves the backend Cuenta state for administrative screens", async () => {
    const request = vi.fn().mockResolvedValue([
      {
        id: "account-1",
        email: "pending@example.test",
        nombre: "Ada",
        apellido: "Lovelace",
        rol: "cliente",
        activo: false,
        estado: "pendiente",
        creado_en: "2026-10-05T00:00:00Z",
      },
    ])
    const api = createAdminApi({ request } as unknown as EdgeAccessClient)

    await expect(api.accounts.list("client-1")).resolves.toMatchObject([
      { id: "account-1", activo: false, estadoCuenta: "pendiente" },
    ])
  })
})

describe("Taller Móvil creation", () => {
  const workshopDto = {
    id: "taller-1",
    nombre: "Taller 4",
    color: "#123456",
    activo: true,
    usuario_id: "account-1",
    email: "taller4@example.test",
    estado_cuenta: "activa",
  }
  const sentBody = (request: ReturnType<typeof vi.fn>) =>
    JSON.parse((request.mock.calls[0][2] as { body: string }).body) as Record<string, unknown>

  it("sends an invitation request without a password field", async () => {
    const request = vi.fn().mockResolvedValue(workshopDto)
    const api = createAdminApi({ request } as unknown as EdgeAccessClient)

    await api.workshops.create({ nombre: "Taller 4", color: "#123456", email: "taller4@example.test", password: "" })

    expect(sentBody(request)).toEqual({ nombre: "Taller 4", color: "#123456", email: "taller4@example.test" })
  })

  it("sends the password only when it is provided", async () => {
    const request = vi.fn().mockResolvedValue(workshopDto)
    const api = createAdminApi({ request } as unknown as EdgeAccessClient)

    await expect(
      api.workshops.create({ nombre: "Taller 4", color: "#123456", email: "taller4@example.test", password: "Taller#2026" }),
    ).resolves.toMatchObject({ id: "taller-1", estadoCuenta: "activa" })

    expect(request).toHaveBeenCalledWith("mobile-workshops", expect.anything(), expect.objectContaining({ method: "POST" }))
    expect(sentBody(request)).toEqual({
      nombre: "Taller 4",
      color: "#123456",
      email: "taller4@example.test",
      password: "Taller#2026",
    })
  })
})

describe("Taller Móvil without an account", () => {
  const bareDto = { id: "taller-2", nombre: "Taller 5", color: "#654321", activo: true, usuario_id: "cuenta-5", email: "taller5@example.test", estado_cuenta: "pendiente" }
  const sentBody = (request: ReturnType<typeof vi.fn>) =>
    JSON.parse((request.mock.calls[0][2] as { body: string }).body) as Record<string, unknown>

  it("deletes the Taller through the edge", async () => {
    const request = vi.fn().mockResolvedValue({ deleted: true })
    const api = createAdminApi({ request } as unknown as EdgeAccessClient)

    await expect(api.workshops.delete("taller-2")).resolves.toBeUndefined()
    expect(request).toHaveBeenCalledWith("mobile-workshops/taller-2", expect.anything(), { method: "DELETE" })
  })

  it("attaches an account by invitation without a password field", async () => {
    const request = vi.fn().mockResolvedValue(bareDto)
    const api = createAdminApi({ request } as unknown as EdgeAccessClient)

    await expect(api.workshops.attachAccount("taller-2", { email: " taller5@example.test ", password: "" }))
      .resolves.toMatchObject({ id: "taller-2", usuarioId: "cuenta-5", estadoCuenta: "pendiente" })
    expect(request).toHaveBeenCalledWith("mobile-workshops/taller-2/account", expect.anything(), expect.objectContaining({ method: "POST" }))
    expect(sentBody(request)).toEqual({ email: "taller5@example.test" })
  })

  it("attaches an account with a password only when provided", async () => {
    const request = vi.fn().mockResolvedValue({ ...bareDto, estado_cuenta: "activa" })
    const api = createAdminApi({ request } as unknown as EdgeAccessClient)

    await api.workshops.attachAccount("taller-2", { email: "taller5@example.test", password: "Taller#2026" })
    expect(sentBody(request)).toEqual({ email: "taller5@example.test", password: "Taller#2026" })
  })
})
