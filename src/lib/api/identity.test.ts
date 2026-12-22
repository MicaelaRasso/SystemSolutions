import { describe, expect, it, vi } from "vitest"

import { EdgeAccessClient } from "../services/edge"
import { createIdentityApi } from "./identity"

const administrator = {
  id: "00000000-0000-0000-0000-000000000001",
  email: "admin@example.test",
  nombre: "Ana",
  apellido: "Admin",
  rol: "administrador_regular",
  activo: true,
  estado: "activa",
  creado_en: "2026-10-06T00:00:00Z",
}

describe("identity administrator API", () => {
  it("lists, creates, and changes administrator account state through identity-admin", async () => {
    const request = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify([administrator])))
      .mockResolvedValueOnce(new Response(JSON.stringify(administrator)))
      .mockResolvedValueOnce(new Response(JSON.stringify(administrator)))
    const edge = new EdgeAccessClient({ baseUrl: "https://example.test", request })
    const api = createIdentityApi(edge)

    await expect(api.administrators.list()).resolves.toEqual([administrator])
    await expect(api.administrators.create({
      email: administrator.email,
      nombre: administrator.nombre,
      apellido: administrator.apellido,
      rol: "administrador_regular",
    })).resolves.toEqual(administrator)
    await expect(api.administrators.setActive(administrator.id, false)).resolves.toEqual(administrator)

    expect(request).toHaveBeenNthCalledWith(1,
      "https://example.test/functions/v1/identity-admin/accounts/administrators",
      expect.any(Object),
    )
    expect(request).toHaveBeenNthCalledWith(2,
      "https://example.test/functions/v1/identity-admin/accounts/administrators",
      expect.objectContaining({ method: "POST", body: JSON.stringify({
        email: administrator.email,
        nombre: administrator.nombre,
        apellido: administrator.apellido,
        rol: "administrador_regular",
      }) }),
    )
    expect(request).toHaveBeenNthCalledWith(3,
      `https://example.test/functions/v1/identity-admin/accounts/administrators/${administrator.id}`,
      expect.objectContaining({ method: "PATCH", body: JSON.stringify({ activo: false }) }),
    )
  })

  it("creates an administrator with a password only when one is given", async () => {
    const request = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify(administrator)))
      .mockResolvedValueOnce(new Response(JSON.stringify(administrator)))
    const edge = new EdgeAccessClient({ baseUrl: "https://example.test", request })
    const api = createIdentityApi(edge)
    const data = {
      email: administrator.email,
      nombre: administrator.nombre,
      apellido: administrator.apellido,
      rol: "administrador_regular" as const,
    }

    await api.administrators.create({ ...data, password: "Admin#2026" })
    await api.administrators.create({ ...data, password: "" })

    expect(request).toHaveBeenNthCalledWith(1,
      "https://example.test/functions/v1/identity-admin/accounts/administrators",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ ...data, password: "Admin#2026" }) }),
    )
    expect(request).toHaveBeenNthCalledWith(2,
      "https://example.test/functions/v1/identity-admin/accounts/administrators",
      expect.objectContaining({ method: "POST", body: JSON.stringify(data) }),
    )
  })

  it("sets another account's password through identity-admin", async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ updated: true })))
    const edge = new EdgeAccessClient({ baseUrl: "https://example.test", request })
    const api = createIdentityApi(edge)

    await expect(api.setAccountPassword(administrator.id, "Nueva#2026")).resolves.toEqual({ updated: true })
    expect(request).toHaveBeenCalledWith(
      `https://example.test/functions/v1/identity-admin/accounts/${administrator.id}/password`,
      expect.objectContaining({ method: "POST", body: JSON.stringify({ password: "Nueva#2026" }) }),
    )
  })

  it("requests owner password recovery without revealing account lookup results", async () => {
    const resetPasswordForEmail = vi.fn().mockResolvedValue({ error: null })
    const auth = () => ({ auth: { resetPasswordForEmail } }) as never
    const edge = new EdgeAccessClient({ baseUrl: "https://example.test" })
    const api = createIdentityApi(edge, auth)

    await expect(api.requestPasswordReset(" owner@example.test ", "https://example.test/reset"))
      .resolves.toEqual({ requested: true })
    expect(resetPasswordForEmail).toHaveBeenCalledWith("owner@example.test", {
      redirectTo: "https://example.test/reset",
    })
  })

  it("starts email changes through the signed-in Supabase Auth client", async () => {
    const updateUser = vi.fn().mockResolvedValue({ error: null })
    const auth = () => ({ auth: { updateUser } }) as never
    const request = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify("event-id")))
    const edge = new EdgeAccessClient({ baseUrl: "https://example.test", request })
    const api = createIdentityApi(edge, auth)

    await expect(api.requestEmailChange(" new@example.test "))
      .resolves.toEqual({ verificationRequired: true })
    expect(request).toHaveBeenCalledWith(
      "https://example.test/functions/v1/identity-admin/account-security/email-change",
      expect.objectContaining({ method: "PUT", body: JSON.stringify({ email: "new@example.test" }) }),
    )
    expect(request).toHaveBeenCalledTimes(1)
    expect(updateUser).toHaveBeenCalledWith({ email: "new@example.test" })
    expect(request.mock.invocationCallOrder[0]).toBeLessThan(updateUser.mock.invocationCallOrder[0])
  })

  it("verifies the current password before changing it", async () => {
    const signInWithPassword = vi.fn().mockResolvedValue({ error: null })
    const updateUser = vi.fn().mockResolvedValue({ error: null })
    const auth = () => ({ auth: { signInWithPassword, updateUser } }) as never
    const api = createIdentityApi(new EdgeAccessClient({ baseUrl: "https://example.test" }), auth)

    await expect(api.changePassword(" owner@example.test ", "vieja-clave-123", "nueva-clave-456"))
      .resolves.toEqual({ changed: true })
    expect(signInWithPassword).toHaveBeenCalledWith({
      email: "owner@example.test",
      password: "vieja-clave-123",
    })
    expect(updateUser).toHaveBeenCalledWith({ password: "nueva-clave-456" })
    expect(signInWithPassword.mock.invocationCallOrder[0])
      .toBeLessThan(updateUser.mock.invocationCallOrder[0])
  })

  it("does not change the password when the current one is wrong", async () => {
    const signInWithPassword = vi.fn().mockResolvedValue({ error: { message: "Invalid login credentials" } })
    const updateUser = vi.fn()
    const auth = () => ({ auth: { signInWithPassword, updateUser } }) as never
    const api = createIdentityApi(new EdgeAccessClient({ baseUrl: "https://example.test" }), auth)

    await expect(api.changePassword("owner@example.test", "incorrecta", "nueva-clave-456"))
      .rejects.toThrow("La contraseña actual no es correcta")
    expect(updateUser).not.toHaveBeenCalled()
  })
})

describe("identity Taller Móvil email change", () => {
  it("changes the email directly through identity-admin", async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(JSON.stringify({ changed: true })))
    const api = createIdentityApi(new EdgeAccessClient({ baseUrl: "https://example.test", request }))

    await expect(api.mobileWorkshops.changeEmail("taller-1", " real@example.test ")).resolves.toEqual({ changed: true })
    const [url, init] = request.mock.calls[0]
    expect(url).toBe("https://example.test/functions/v1/identity-admin/mobile-workshops/taller-1/email")
    expect(init).toMatchObject({ method: "POST", body: JSON.stringify({ email: "real@example.test" }) })
  })
})
