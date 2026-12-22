import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import type { RouteHandler } from "../_shared/transport.ts"

const { createAuthAdmin } = vi.hoisted(() => ({ createAuthAdmin: vi.fn() }))
vi.mock("../_shared/admin.ts", () => ({
  createAuthAdmin,
  invitationRedirectTo: () => "https://example.test/setup-password",
  passwordRecoveryRedirectTo: () => "https://example.test/reset-password",
  requireCreatedUser: (user: { id: string } | null, message: string) => {
    if (!user?.id) throw new Error(message)
    return user.id
  },
}))

let handler: RouteHandler
let completeAdminPasswordRecovery: typeof import("./index.ts").completeAdminPasswordRecovery

beforeAll(async () => {
  vi.stubGlobal("Deno", { serve: vi.fn(), env: { get: vi.fn() } })
  const identity = await import("./index.ts")
  handler = identity.identityAdminHandler
  completeAdminPasswordRecovery = identity.completeAdminPasswordRecovery
})

afterAll(() => vi.unstubAllGlobals())
beforeEach(() => vi.clearAllMocks())

const context = (
  request: Request,
  route: string[],
  body: Record<string, unknown>,
  rpc: ReturnType<typeof vi.fn>,
) => ({
  request,
  route,
  body,
  actor: { id: "actor-id", authorization: "Bearer token" },
  db: { rpc } as never,
  correlationId: "correlation-1",
  metadata: {} as never,
})

describe("identity account email safety", () => {
  it("rejects account email changes through the unverified admin route", async () => {
    const updateUserById = vi.fn().mockResolvedValue({ error: null })
    createAuthAdmin.mockResolvedValue({ auth: { admin: { updateUserById } } })
    const rpc = vi.fn()
    const request = new Request("https://example.test/functions/v1/identity-admin/accounts/account-id", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "new@example.test", activo: true }),
    })

    await expect(handler(context(request, ["accounts", "account-id"], {
      email: "new@example.test",
      activo: true,
    }, rpc))).rejects.toThrow("El email solo puede cambiarse mediante el flujo de verificación")

    expect(rpc).not.toHaveBeenCalled()
    expect(createAuthAdmin).not.toHaveBeenCalled()
    expect(updateUserById).not.toHaveBeenCalled()
  })

  it("checks account authorization before applying display metadata", async () => {
    const updateUserById = vi.fn().mockResolvedValue({ error: null })
    createAuthAdmin.mockResolvedValue({ auth: { admin: { updateUserById } } })
    const rpcError = { code: "42501", message: "Not allowed" }
    const rpc = vi.fn().mockResolvedValue({ data: null, error: rpcError })
    const request = new Request("https://example.test/functions/v1/identity-admin/accounts/account-id", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ nombre: "Changed", activo: true }),
    })

    await expect(handler(context(request, ["accounts", "account-id"], {
      nombre: "Changed",
      activo: true,
    }, rpc))).resolves.toEqual({ data: null, error: rpcError })

    expect(createAuthAdmin).not.toHaveBeenCalled()
    expect(updateUserById).not.toHaveBeenCalled()
  })
})

describe("administrator provisioning", () => {
  it("sends the reset email before auditing, and returns audit failures", async () => {
    const sequence: string[] = []
    const sendEmail = vi.fn(async () => { sequence.push("send") })
    const rpc = vi.fn(async () => {
      sequence.push("audit")
      return { data: "audit-id", error: null }
    })

    await expect(completeAdminPasswordRecovery({ rpc } as never, "account-id", "account@example.test", sendEmail))
      .resolves.toEqual({ data: { sent: true }, error: null })
    expect(sequence).toEqual(["send", "audit"])
    expect(rpc).toHaveBeenCalledWith("api_record_auth_event", {
      action_name: "account_password_reset_requested",
      target_account: "account-id",
      event_outcome: "exitoso",
      event_details: {},
    })

    const auditFailure = { code: "42501", message: "audit denied" }
    const failedRpc = vi.fn().mockResolvedValue({ data: null, error: auditFailure })
    await expect(completeAdminPasswordRecovery({ rpc: failedRpc } as never, "account-id", "account@example.test", sendEmail))
      .resolves.toEqual({ data: null, error: auditFailure })
  })

  it("does not write a successful reset audit if email delivery fails", async () => {
    const rpc = vi.fn()
    const sendEmail = vi.fn().mockRejectedValue(new Error("Auth delivery failed"))
    await expect(completeAdminPasswordRecovery({ rpc } as never, "account-id", "account@example.test", sendEmail))
      .rejects.toThrow("Auth delivery failed")
    expect(rpc).not.toHaveBeenCalled()
  })

  it("creates a fixed-role invitation and registers the Cuenta", async () => {
    const inviteUserByEmail = vi.fn().mockResolvedValue({ data: { user: { id: "new-account" } }, error: null })
    const deleteUser = vi.fn()
    createAuthAdmin.mockResolvedValue({ auth: { admin: { inviteUserByEmail, deleteUser } } })
    const created = { id: "new-account", rol: "super_administrador", estado: "pendiente" }
    const rpc = vi.fn()
      .mockResolvedValueOnce({ data: true, error: null })
      .mockResolvedValueOnce({ data: created, error: null })
    const request = new Request("https://example.test/functions/v1/identity-admin/accounts/administrators", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: "new-admin@example.test",
        nombre: "Sol",
        apellido: "Admin",
        rol: "super_administrador",
      }),
    })

    await expect(handler(context(request, ["accounts", "administrators"], {
      email: "new-admin@example.test",
      nombre: "Sol",
      apellido: "Admin",
      rol: "super_administrador",
    }, rpc))).resolves.toEqual({ data: created, error: null })

    expect(inviteUserByEmail).toHaveBeenCalledWith("new-admin@example.test", {
      data: { nombre: "Sol", apellido: "Admin" },
      redirectTo: "https://example.test/setup-password",
    })
    expect(rpc).toHaveBeenNthCalledWith(1, "api_authorize_admin_account_create", {
      account_email: "new-admin@example.test",
      account_role: "super_administrador",
    })
    expect(rpc).toHaveBeenNthCalledWith(2, "api_create_admin_account", {
      account_id: "new-account",
      account_role: "super_administrador",
    })
    expect(deleteUser).not.toHaveBeenCalled()
  })

  it("rolls back the invited Auth identity when Cuenta registration fails", async () => {
    const inviteUserByEmail = vi.fn().mockResolvedValue({ data: { user: { id: "new-account" } }, error: null })
    const deleteUser = vi.fn().mockResolvedValue({ error: null })
    createAuthAdmin.mockResolvedValue({ auth: { admin: { inviteUserByEmail, deleteUser } } })
    const registrationError = { code: "23505", message: "duplicate" }
    const rpc = vi.fn()
      .mockResolvedValueOnce({ data: true, error: null })
      .mockResolvedValueOnce({ data: null, error: registrationError })
      .mockResolvedValueOnce({ data: "audit-id", error: null })
    const request = new Request("https://example.test/functions/v1/identity-admin/accounts/administrators", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: "duplicate@example.test",
        nombre: "Sol",
        apellido: "Admin",
        rol: "administrador_regular",
      }),
    })

    await expect(handler(context(request, ["accounts", "administrators"], {
      email: "duplicate@example.test",
      nombre: "Sol",
      apellido: "Admin",
      rol: "administrador_regular",
    }, rpc))).resolves.toEqual({ data: null, error: registrationError })

    expect(deleteUser).toHaveBeenCalledWith("new-account")
  })

  it("does not send an administrator invitation when authorization fails", async () => {
    const inviteUserByEmail = vi.fn()
    createAuthAdmin.mockResolvedValue({ auth: { admin: { inviteUserByEmail } } })
    const denied = { code: "42501", message: "Only a super administrator can create administrators" }
    const rpc = vi.fn().mockResolvedValue({ data: null, error: denied })
    const request = new Request("https://example.test/functions/v1/identity-admin/accounts/administrators", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: "new-admin@example.test",
        nombre: "Sol",
        apellido: "Admin",
        rol: "administrador_regular",
      }),
    })

    await expect(handler(context(request, ["accounts", "administrators"], {
      email: "new-admin@example.test",
      nombre: "Sol",
      apellido: "Admin",
      rol: "administrador_regular",
    }, rpc))).resolves.toEqual({ data: null, error: denied })

    expect(rpc).toHaveBeenCalledTimes(1)
    expect(inviteUserByEmail).not.toHaveBeenCalled()
  })

  it("records an Auth invitation delivery failure without storing the email", async () => {
    const inviteUserByEmail = vi.fn().mockResolvedValue({ data: { user: null }, error: { message: "SMTP rejected private@example.test" } })
    createAuthAdmin.mockResolvedValue({ auth: { admin: { inviteUserByEmail } } })
    const rpc = vi.fn()
      .mockResolvedValueOnce({ data: true, error: null })
      .mockResolvedValueOnce({ data: "audit-id", error: null })
    const request = new Request("https://example.test/functions/v1/identity-admin/accounts/administrators", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "private@example.test", rol: "administrador_regular" }),
    })

    await expect(handler(context(request, ["accounts", "administrators"], {
      email: "private@example.test",
      rol: "administrador_regular",
    }, rpc))).rejects.toThrow("No se pudo enviar la invitación")

    expect(rpc).toHaveBeenNthCalledWith(2, "api_record_auth_event", {
      action_name: "account_invited",
      target_account: null,
      event_outcome: "fallido",
      event_details: { reason: "auth_invite_failed" },
    })
    expect(JSON.stringify(rpc.mock.calls[1])).not.toContain("private@example.test")
  })

  it("records an email-change request attempt during authenticated preflight", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: "audit-id", error: null })
    const preflightRequest = new Request("https://example.test/functions/v1/identity-admin/account-security/email-change", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "new@example.test" }),
    })
    await expect(handler(context(preflightRequest, ["account-security", "email-change"], {
      email: "new@example.test",
    }, rpc))).resolves.toEqual({ data: "audit-id", error: null })
    expect(rpc).toHaveBeenCalledWith("api_record_auth_event", {
      action_name: "email_change_requested",
      target_account: "actor-id",
      event_outcome: "solicitado",
      event_details: {},
    })
  })

  it("renews a pending invitation for the same Auth identity", async () => {
    const inviteUserByEmail = vi.fn().mockResolvedValue({ data: { user: { id: "account-id" } }, error: null })
    createAuthAdmin.mockResolvedValue({ auth: { admin: { inviteUserByEmail } } })
    const rpc = vi.fn()
      .mockResolvedValueOnce({ data: { id: "account-id", email: "pending@example.test" }, error: null })
      .mockResolvedValueOnce({ data: "audit-id", error: null })
    const resendRequest = new Request("https://example.test/functions/v1/identity-admin/accounts/account-id/invitation/resend", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    })
    await expect(handler(context(resendRequest, ["accounts", "account-id", "invitation", "resend"], {}, rpc)))
      .resolves.toEqual({ data: { sent: true }, error: null })
    expect(inviteUserByEmail).toHaveBeenCalledWith("pending@example.test", {
      redirectTo: "https://example.test/setup-password",
    })
    expect(rpc).toHaveBeenNthCalledWith(1, "api_pending_invitation_target", { target: "account-id" })
    expect(rpc).toHaveBeenNthCalledWith(2, "api_record_auth_event", {
      action_name: "account_invitation_resent",
      target_account: "account-id",
      event_outcome: "exitoso",
      event_details: {},
    })
  })

  it("does not claim it recovered a lost email", async () => {
    const rpc = vi.fn()
    const recoveryRequest = new Request("https://example.test/functions/v1/identity-admin/accounts/account-id/email-recovery", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "new@example.test", verification_reference: "case-123" }),
    })
    await expect(handler(context(recoveryRequest, ["accounts", "account-id", "email-recovery"], {
      email: "new@example.test",
      verification_reference: "case-123",
    }, rpc))).rejects.toThrow("no permite enviar un cambio de email administrado")
    expect(rpc).not.toHaveBeenCalled()
    expect(createAuthAdmin).not.toHaveBeenCalled()
  })

  it("rejects unsupported roles before sending an invitation", async () => {
    const rpc = vi.fn()
    const request = new Request("https://example.test/functions/v1/identity-admin/accounts/administrators", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "person@example.test", rol: "cliente" }),
    })

    await expect(handler(context(request, ["accounts", "administrators"], {
      email: "person@example.test",
      rol: "cliente",
    }, rpc))).rejects.toThrow("El rol de administrador no es válido")

    expect(createAuthAdmin).not.toHaveBeenCalled()
    expect(rpc).not.toHaveBeenCalled()
  })
})

describe("mobile workshop creation with a password", () => {
  const workshopRow = { id: "taller-1", nombre: "Taller 4", color: "#123456", activo: true, usuario_id: "new-account", email: "taller4@example.test", estado_cuenta: "activa" }
  const body = { nombre: "Taller 4", color: "#123456", email: "taller4@example.test", password: "Taller#2026" }
  const request = () => new Request("https://example.test/functions/v1/identity-admin/mobile-workshops", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  })

  it("creates the Auth user without email, registers the Taller, then sets the password and confirms", async () => {
    const calls: string[] = []
    const inviteUserByEmail = vi.fn()
    const createUser = vi.fn(async () => {
      calls.push("createUser")
      return { data: { user: { id: "new-account" } }, error: null }
    })
    const updateUserById = vi.fn(async () => {
      calls.push("updateUserById")
      return { error: null }
    })
    const deleteUser = vi.fn()
    createAuthAdmin.mockResolvedValue({ auth: { admin: { inviteUserByEmail, createUser, updateUserById, deleteUser } } })
    const rpc = vi.fn(async (name: string) => {
      calls.push(name)
      if (name === "api_workshops") return { data: [workshopRow], error: null }
      return { data: name === "api_create_workshop" ? workshopRow : true, error: null }
    })

    await expect(handler(context(request(), ["mobile-workshops"], body, rpc))).resolves.toEqual({ data: workshopRow, error: null })

    expect(inviteUserByEmail).not.toHaveBeenCalled()
    expect(createUser).toHaveBeenCalledWith({
      email: "taller4@example.test",
      email_confirm: false,
      user_metadata: { nombre: "Taller 4", apellido: "" },
    })
    expect(rpc).toHaveBeenCalledWith("api_create_workshop", {
      workshop_name: "Taller 4",
      workshop_color: "#123456",
      account_id: "new-account",
    })
    expect(updateUserById).toHaveBeenCalledWith("new-account", { password: "Taller#2026", email_confirm: true })
    expect(calls).toEqual([
      "api_authorize_account_provisioning",
      "createUser",
      "api_create_workshop",
      "updateUserById",
      "api_workshops",
    ])
    expect(deleteUser).not.toHaveBeenCalled()
  })

  it("rejects a weak password before any Auth call", async () => {
    const rpc = vi.fn()
    const weak = { ...body, password: "taller" }
    await expect(handler(context(request(), ["mobile-workshops"], weak, rpc))).rejects.toMatchObject({
      status: 400,
      message: "La contraseña debe tener al menos 8 caracteres.",
    })
    expect(createAuthAdmin).not.toHaveBeenCalled()
    expect(rpc).not.toHaveBeenCalled()
  })

  it("rejects an invalid email before any Auth call", async () => {
    const rpc = vi.fn()
    await expect(handler(context(request(), ["mobile-workshops"], { ...body, email: "taller" }, rpc))).rejects.toMatchObject({
      status: 400,
      message: "El email de la cuenta no es válido",
    })
    expect(createAuthAdmin).not.toHaveBeenCalled()
  })

  it("reports a duplicate email as 409 and audits it", async () => {
    const createUser = vi.fn().mockResolvedValue({ data: { user: null }, error: { message: "A user with this email address has already been registered" } })
    const updateUserById = vi.fn()
    createAuthAdmin.mockResolvedValue({ auth: { admin: { createUser, updateUserById } } })
    const rpc = vi.fn().mockResolvedValue({ data: true, error: null })

    await expect(handler(context(request(), ["mobile-workshops"], body, rpc))).rejects.toMatchObject({
      status: 409,
      message: "Ya existe una cuenta con ese email",
    })
    expect(rpc).toHaveBeenLastCalledWith("api_record_auth_event", expect.objectContaining({
      event_details: { reason: "duplicate_email" },
    }))
    expect(updateUserById).not.toHaveBeenCalled()
  })

  it("rolls back the Auth user when the Taller cannot be registered", async () => {
    const createUser = vi.fn().mockResolvedValue({ data: { user: { id: "new-account" } }, error: null })
    const updateUserById = vi.fn()
    const deleteUser = vi.fn().mockResolvedValue({ error: null })
    createAuthAdmin.mockResolvedValue({ auth: { admin: { createUser, updateUserById, deleteUser } } })
    const registrationError = { code: "23505", message: "duplicate" }
    const rpc = vi.fn()
      .mockResolvedValueOnce({ data: true, error: null })
      .mockResolvedValueOnce({ data: null, error: registrationError })
      .mockResolvedValueOnce({ data: "audit-id", error: null })

    await expect(handler(context(request(), ["mobile-workshops"], body, rpc))).resolves.toEqual({ data: null, error: registrationError })
    expect(deleteUser).toHaveBeenCalledWith("new-account")
    expect(updateUserById).not.toHaveBeenCalled()
  })

  it("rolls back the Auth user when the password cannot be set", async () => {
    const createUser = vi.fn().mockResolvedValue({ data: { user: { id: "new-account" } }, error: null })
    const updateUserById = vi.fn().mockResolvedValue({ error: { message: "weak password" } })
    const deleteUser = vi.fn().mockResolvedValue({ error: null })
    createAuthAdmin.mockResolvedValue({ auth: { admin: { createUser, updateUserById, deleteUser } } })
    const rpc = vi.fn().mockResolvedValue({ data: true, error: null })

    await expect(handler(context(request(), ["mobile-workshops"], body, rpc))).rejects.toMatchObject({
      status: 502,
      message: "No se pudo crear la cuenta del Taller",
    })
    expect(deleteUser).toHaveBeenCalledWith("new-account")
  })
})

describe("administrator-set account password", () => {
  const request = () => new Request("https://example.test/functions/v1/identity-admin/accounts/target-id/password", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: "Nueva#2026" }),
  })
  const target = { id: "target-id", rol: "taller_movil", estado: "pendiente" }

  it("authorizes, sets the password confirming the email, then audits without the password", async () => {
    const calls: string[] = []
    const updateUserById = vi.fn(async () => {
      calls.push("updateUserById")
      return { error: null }
    })
    createAuthAdmin.mockResolvedValue({ auth: { admin: { updateUserById } } })
    const rpc = vi.fn(async (name: string) => {
      calls.push(name)
      return { data: name === "api_authorize_account_password_set" ? { data: target, error: null } : "audit-id", error: null }
    })

    await expect(handler(context(request(), ["accounts", "target-id", "password"], { password: "Nueva#2026" }, rpc)))
      .resolves.toEqual({ data: { updated: true }, error: null })

    expect(rpc).toHaveBeenCalledWith("api_authorize_account_password_set", { target: "target-id" })
    expect(updateUserById).toHaveBeenCalledWith("target-id", { password: "Nueva#2026", email_confirm: true })
    expect(rpc).toHaveBeenLastCalledWith("api_record_auth_event", {
      action_name: "account_password_set_by_admin",
      target_account: "target-id",
      event_outcome: "exitoso",
      event_details: {},
    })
    expect(calls).toEqual(["api_authorize_account_password_set", "updateUserById", "api_record_auth_event"])
    expect(JSON.stringify(rpc.mock.calls)).not.toContain("Nueva#2026")
  })

  it("rejects a weak password before any other call", async () => {
    const rpc = vi.fn()
    await expect(handler(context(request(), ["accounts", "target-id", "password"], { password: "debil" }, rpc))).rejects.toMatchObject({
      status: 400,
      message: "La contraseña debe tener al menos 8 caracteres.",
    })
    await expect(handler(context(request(), ["accounts", "target-id", "password"], {}, rpc))).rejects.toMatchObject({ status: 400 })
    expect(rpc).not.toHaveBeenCalled()
    expect(createAuthAdmin).not.toHaveBeenCalled()
  })

  it("returns the authorization denial through transport without touching Auth", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: { data: null, error: { code: "forbidden", message: "Only a Súper administrador can set administrator passwords" } },
      error: null,
    })
    await expect(handler(context(request(), ["accounts", "target-id", "password"], { password: "Nueva#2026" }, rpc)))
      .resolves.toEqual({ data: null, error: { code: "42501", message: "Only a Súper administrador can set administrator passwords" } })
    expect(createAuthAdmin).not.toHaveBeenCalled()
    expect(rpc).toHaveBeenCalledTimes(1)
  })

  it("audits a failed Auth update and answers 502", async () => {
    const updateUserById = vi.fn().mockResolvedValue({ error: { message: "boom" } })
    createAuthAdmin.mockResolvedValue({ auth: { admin: { updateUserById } } })
    const rpc = vi.fn()
      .mockResolvedValueOnce({ data: { data: target, error: null }, error: null })
      .mockResolvedValueOnce({ data: "audit-id", error: null })

    await expect(handler(context(request(), ["accounts", "target-id", "password"], { password: "Nueva#2026" }, rpc))).rejects.toMatchObject({
      status: 502,
      message: "No se pudo restablecer la contraseña",
    })
    expect(rpc).toHaveBeenLastCalledWith("api_record_auth_event", {
      action_name: "account_password_set_by_admin",
      target_account: "target-id",
      event_outcome: "fallido",
      event_details: { reason: "auth_update_failed" },
    })
  })
})

describe("administrator creation with a password", () => {
  const created = { id: "new-account", rol: "administrador_regular", estado: "pendiente" }
  const body = { email: "new-admin@example.test", nombre: "Sol", apellido: "Admin", rol: "administrador_regular", password: "Admin#2026" }
  const request = () => new Request("https://example.test/functions/v1/identity-admin/accounts/administrators", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  })

  it("creates the Auth user without email, registers the Cuenta, then sets the password and confirms", async () => {
    const calls: string[] = []
    const inviteUserByEmail = vi.fn()
    const createUser = vi.fn(async () => {
      calls.push("createUser")
      return { data: { user: { id: "new-account" } }, error: null }
    })
    const updateUserById = vi.fn(async () => {
      calls.push("updateUserById")
      return { error: null }
    })
    const deleteUser = vi.fn()
    createAuthAdmin.mockResolvedValue({ auth: { admin: { inviteUserByEmail, createUser, updateUserById, deleteUser } } })
    const rpc = vi.fn(async (name: string) => {
      calls.push(name)
      if (name === "api_admin_accounts") return { data: [{ ...created, estado: "activa" }], error: null }
      return { data: name === "api_create_admin_account" ? created : true, error: null }
    })

    await expect(handler(context(request(), ["accounts", "administrators"], body, rpc)))
      .resolves.toEqual({ data: { ...created, estado: "activa" }, error: null })

    expect(inviteUserByEmail).not.toHaveBeenCalled()
    expect(createUser).toHaveBeenCalledWith({
      email: "new-admin@example.test",
      email_confirm: false,
      user_metadata: { nombre: "Sol", apellido: "Admin" },
    })
    expect(updateUserById).toHaveBeenCalledWith("new-account", { password: "Admin#2026", email_confirm: true })
    expect(calls).toEqual([
      "api_authorize_admin_account_create",
      "createUser",
      "api_create_admin_account",
      "updateUserById",
      "api_admin_accounts",
    ])
    expect(deleteUser).not.toHaveBeenCalled()
  })

  it("rejects a weak password before any other call", async () => {
    const rpc = vi.fn()
    await expect(handler(context(request(), ["accounts", "administrators"], { ...body, password: "admin" }, rpc))).rejects.toMatchObject({
      status: 400,
      message: "La contraseña debe tener al menos 8 caracteres.",
    })
    expect(rpc).not.toHaveBeenCalled()
    expect(createAuthAdmin).not.toHaveBeenCalled()
  })

  it("rolls back the Auth user when the Cuenta cannot be registered", async () => {
    const createUser = vi.fn().mockResolvedValue({ data: { user: { id: "new-account" } }, error: null })
    const updateUserById = vi.fn()
    const deleteUser = vi.fn().mockResolvedValue({ error: null })
    createAuthAdmin.mockResolvedValue({ auth: { admin: { createUser, updateUserById, deleteUser } } })
    const registrationError = { code: "23505", message: "duplicate" }
    const rpc = vi.fn()
      .mockResolvedValueOnce({ data: true, error: null })
      .mockResolvedValueOnce({ data: null, error: registrationError })
      .mockResolvedValueOnce({ data: "audit-id", error: null })

    await expect(handler(context(request(), ["accounts", "administrators"], body, rpc))).resolves.toEqual({ data: null, error: registrationError })
    expect(deleteUser).toHaveBeenCalledWith("new-account")
    expect(updateUserById).not.toHaveBeenCalled()
  })

  it("rolls back the Auth user when the password cannot be set", async () => {
    const createUser = vi.fn().mockResolvedValue({ data: { user: { id: "new-account" } }, error: null })
    const updateUserById = vi.fn().mockResolvedValue({ error: { message: "weak password" } })
    const deleteUser = vi.fn().mockResolvedValue({ error: null })
    createAuthAdmin.mockResolvedValue({ auth: { admin: { createUser, updateUserById, deleteUser } } })
    const rpc = vi.fn()
      .mockResolvedValueOnce({ data: true, error: null })
      .mockResolvedValueOnce({ data: created, error: null })
      .mockResolvedValue({ data: "audit-id", error: null })

    await expect(handler(context(request(), ["accounts", "administrators"], body, rpc))).rejects.toMatchObject({
      status: 502,
      message: "No se pudo crear la cuenta de administrador",
    })
    expect(deleteUser).toHaveBeenCalledWith("new-account")
    expect(rpc).toHaveBeenLastCalledWith("api_record_auth_event", expect.objectContaining({
      event_details: { reason: "auth_activation_failed" },
    }))
  })
})

describe("mobile workshop deletion", () => {
  const request = () => new Request("https://example.test/functions/v1/identity-admin/mobile-workshops/taller-1", { method: "DELETE" })

  it("deletes the Taller through api_delete_workshop", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { deleted: true }, error: null })
    await expect(handler(context(request(), ["mobile-workshops", "taller-1"], {}, rpc))).resolves.toEqual({ data: { deleted: true }, error: null })
    expect(rpc).toHaveBeenCalledWith("api_delete_workshop", { target: "taller-1" })
    expect(createAuthAdmin).not.toHaveBeenCalled()
  })

  it("passes the refusal through the transport", async () => {
    const refusal = { code: "23514", message: "This workshop has history and cannot be deleted; keep it inactive" }
    const rpc = vi.fn().mockResolvedValue({ data: null, error: refusal })
    await expect(handler(context(request(), ["mobile-workshops", "taller-1"], {}, rpc))).resolves.toEqual({ data: null, error: refusal })
  })
})

describe("mobile workshop account for an existing Taller", () => {
  const bare = { id: "taller-1", nombre: "Taller 4", color: "#123456", activo: false, usuario_id: null, email: "", estado_cuenta: null }
  const attached = { ...bare, activo: true, usuario_id: "new-account", email: "taller4@example.test", estado_cuenta: "activa" }
  const request = () => new Request("https://example.test/functions/v1/identity-admin/mobile-workshops/taller-1/account", { method: "POST" })
  const route = ["mobile-workshops", "taller-1", "account"]
  const rpcWith = (calls: string[], overrides: Record<string, { data: unknown; error: unknown }> = {}) => {
    let listed = 0
    return vi.fn(async (name: string) => {
      calls.push(name)
      if (overrides[name]) return overrides[name]
      if (name === "api_workshops") return { data: [listed++ === 0 ? bare : attached], error: null }
      if (name === "api_attach_workshop_account") return { data: attached, error: null }
      return { data: true, error: null }
    })
  }

  it("with a password: creates the Auth user, attaches it, then sets the password", async () => {
    const calls: string[] = []
    const inviteUserByEmail = vi.fn()
    const createUser = vi.fn(async () => {
      calls.push("createUser")
      return { data: { user: { id: "new-account" } }, error: null }
    })
    const updateUserById = vi.fn(async () => {
      calls.push("updateUserById")
      return { error: null }
    })
    const deleteUser = vi.fn()
    createAuthAdmin.mockResolvedValue({ auth: { admin: { inviteUserByEmail, createUser, updateUserById, deleteUser } } })
    const rpc = rpcWith(calls)

    await expect(handler(context(request(), route, { email: " taller4@example.test ", password: "Taller#2026" }, rpc)))
      .resolves.toEqual({ data: attached, error: null })

    expect(createUser).toHaveBeenCalledWith({
      email: "taller4@example.test",
      email_confirm: false,
      user_metadata: { nombre: "Taller 4", apellido: "" },
    })
    expect(rpc).toHaveBeenCalledWith("api_authorize_account_provisioning", { account_kind: "taller_movil", target_client: null })
    expect(rpc).toHaveBeenCalledWith("api_attach_workshop_account", { target: "taller-1", account_id: "new-account" })
    expect(updateUserById).toHaveBeenCalledWith("new-account", { password: "Taller#2026", email_confirm: true })
    expect(calls).toEqual([
      "api_authorize_account_provisioning",
      "api_workshops",
      "createUser",
      "api_attach_workshop_account",
      "updateUserById",
      "api_workshops",
    ])
    expect(inviteUserByEmail).not.toHaveBeenCalled()
    expect(deleteUser).not.toHaveBeenCalled()
  })

  it("without a password: sends the invitation and attaches the account", async () => {
    const calls: string[] = []
    const inviteUserByEmail = vi.fn().mockResolvedValue({ data: { user: { id: "new-account" } }, error: null })
    const createUser = vi.fn()
    createAuthAdmin.mockResolvedValue({ auth: { admin: { inviteUserByEmail, createUser } } })
    const rpc = rpcWith(calls)

    await expect(handler(context(request(), route, { email: "taller4@example.test", password: "" }, rpc)))
      .resolves.toEqual({ data: attached, error: null })

    expect(inviteUserByEmail).toHaveBeenCalledWith("taller4@example.test", {
      data: { nombre: "Taller 4", apellido: "" },
      redirectTo: "https://example.test/setup-password",
    })
    expect(createUser).not.toHaveBeenCalled()
    expect(rpc).toHaveBeenCalledWith("api_attach_workshop_account", { target: "taller-1", account_id: "new-account" })
  })

  it("rejects a weak password or an invalid email before any call", async () => {
    const rpc = vi.fn()
    await expect(handler(context(request(), route, { email: "taller4@example.test", password: "taller" }, rpc))).rejects.toMatchObject({
      status: 400,
      message: "La contraseña debe tener al menos 8 caracteres.",
    })
    await expect(handler(context(request(), route, { email: "taller" }, rpc))).rejects.toMatchObject({
      status: 400,
      message: "El email de la cuenta no es válido",
    })
    expect(rpc).not.toHaveBeenCalled()
    expect(createAuthAdmin).not.toHaveBeenCalled()
  })

  it("refuses before any Auth call when the Taller already has an account or does not exist", async () => {
    const withAccount = vi.fn(async (name: string) =>
      name === "api_workshops" ? { data: [attached], error: null } : { data: true, error: null })
    await expect(handler(context(request(), route, { email: "otro@example.test" }, withAccount))).rejects.toMatchObject({
      status: 409,
      message: "El Taller Móvil ya tiene una cuenta de acceso",
    })
    const missing = vi.fn(async (name: string) =>
      name === "api_workshops" ? { data: [], error: null } : { data: true, error: null })
    await expect(handler(context(request(), route, { email: "otro@example.test" }, missing))).rejects.toMatchObject({
      status: 404,
      message: "No se encontró el Taller Móvil",
    })
    expect(createAuthAdmin).not.toHaveBeenCalled()
  })

  it("stops when provisioning is not authorized", async () => {
    const denied = { code: "42501", message: "Only an active Administrador can provision accounts" }
    const rpc = vi.fn().mockResolvedValue({ data: { data: null, error: { code: "forbidden", message: denied.message } }, error: null })
    await expect(handler(context(request(), route, { email: "taller4@example.test" }, rpc))).resolves.toEqual({ data: null, error: denied })
    expect(createAuthAdmin).not.toHaveBeenCalled()
  })

  it("rolls back the Auth user and audits when the account cannot be attached", async () => {
    const createUser = vi.fn().mockResolvedValue({ data: { user: { id: "new-account" } }, error: null })
    const updateUserById = vi.fn()
    const deleteUser = vi.fn().mockResolvedValue({ error: null })
    createAuthAdmin.mockResolvedValue({ auth: { admin: { createUser, updateUserById, deleteUser } } })
    const refusal = { code: "23514", message: "This workshop already has an account" }
    const rpc = rpcWith([], { api_attach_workshop_account: { data: null, error: refusal } })

    await expect(handler(context(request(), route, { email: "taller4@example.test", password: "Taller#2026" }, rpc)))
      .resolves.toEqual({ data: null, error: refusal })
    expect(deleteUser).toHaveBeenCalledWith("new-account")
    expect(updateUserById).not.toHaveBeenCalled()
    expect(rpc).toHaveBeenLastCalledWith("api_record_auth_event", expect.objectContaining({
      event_details: { reason: "account_registration_failed" },
    }))
  })

  it("rolls back the Auth user when the password cannot be set", async () => {
    const createUser = vi.fn().mockResolvedValue({ data: { user: { id: "new-account" } }, error: null })
    const updateUserById = vi.fn().mockResolvedValue({ error: { message: "weak password" } })
    const deleteUser = vi.fn().mockResolvedValue({ error: null })
    createAuthAdmin.mockResolvedValue({ auth: { admin: { createUser, updateUserById, deleteUser } } })
    const rpc = rpcWith([])

    await expect(handler(context(request(), route, { email: "taller4@example.test", password: "Taller#2026" }, rpc))).rejects.toMatchObject({
      status: 502,
      message: "No se pudo crear la cuenta del Taller",
    })
    expect(deleteUser).toHaveBeenCalledWith("new-account")
  })
})

describe("direct mobile workshop email change by an administrator", () => {
  const request = () => new Request("https://example.test/functions/v1/identity-admin/mobile-workshops/taller-1/email", { method: "POST" })
  const route = ["mobile-workshops", "taller-1", "email"]
  const target = { account_id: "taller-account", email: "falso@example.test", workshop_id: "taller-1" }
  const rpcOk = () => vi.fn(async (name: string) =>
    name === "api_authorize_workshop_account"
      ? { data: { data: target, error: null }, error: null }
      : name === "api_account_email_in_use"
        ? { data: false, error: null }
        : { data: "audit-id", error: null })

  it("changes the email directly, confirmed, without verification links, and audits it", async () => {
    const updateUserById = vi.fn().mockResolvedValue({ error: null })
    const generateLink = vi.fn()
    createAuthAdmin.mockResolvedValue({ auth: { admin: { updateUserById, generateLink } } })
    const rpc = rpcOk()

    await expect(handler(context(request(), route, { email: " real@example.test " }, rpc))).resolves.toEqual({ data: { changed: true }, error: null })

    expect(rpc).toHaveBeenCalledWith("api_authorize_workshop_account", { target: "taller-1" })
    expect(updateUserById).toHaveBeenCalledWith("taller-account", { email: "real@example.test", email_confirm: true })
    expect(generateLink).not.toHaveBeenCalled()
    expect(rpc).toHaveBeenLastCalledWith("api_record_workshop_account_event", {
      target: "taller-account",
      action_name: "email_changed_by_administrator",
      event_outcome: "exitoso",
      event_details: {},
    })
  })

  it("rejects the same email with 400 before any Auth call", async () => {
    const rpc = rpcOk()
    await expect(handler(context(request(), route, { email: "FALSO@example.test" }, rpc))).rejects.toMatchObject({
      status: 400,
      message: "Ingresá un correo distinto al actual",
    })
    expect(createAuthAdmin).not.toHaveBeenCalled()
  })

  it("reports a duplicate email as 409 and audits the failure", async () => {
    const updateUserById = vi.fn().mockResolvedValue({ error: { message: "A user with this email address has already been registered" } })
    createAuthAdmin.mockResolvedValue({ auth: { admin: { updateUserById } } })
    const rpc = rpcOk()

    await expect(handler(context(request(), route, { email: "otro@example.test" }, rpc))).rejects.toMatchObject({
      status: 409,
      message: "Ya existe una cuenta con ese email",
    })
    expect(rpc).toHaveBeenLastCalledWith("api_record_workshop_account_event", {
      target: "taller-account",
      action_name: "email_changed_by_administrator",
      event_outcome: "fallido",
      event_details: { reason: "duplicate_email" },
    })
  })

  it("reports other Auth failures as 502", async () => {
    const updateUserById = vi.fn().mockResolvedValue({ error: { message: "boom" } })
    createAuthAdmin.mockResolvedValue({ auth: { admin: { updateUserById } } })
    await expect(handler(context(request(), route, { email: "otro@example.test" }, rpcOk()))).rejects.toMatchObject({
      status: 502,
      message: "No se pudo cambiar el correo del taller",
    })
  })
})

describe("mobile workshop email change against an email already in use", () => {
  const request = () => new Request("https://example.test/functions/v1/identity-admin/mobile-workshops/taller-1/email", { method: "POST" })
  const route = ["mobile-workshops", "taller-1", "email"]
  const target = { account_id: "taller-account", email: "falso@example.test", workshop_id: "taller-1" }

  it("rejects with 409 before calling Auth when the email belongs to another account", async () => {
    const updateUserById = vi.fn()
    createAuthAdmin.mockResolvedValue({ auth: { admin: { updateUserById } } })
    const rpc = vi.fn(async (name: string) => {
      if (name === "api_authorize_workshop_account") return { data: { data: target, error: null }, error: null }
      if (name === "api_account_email_in_use") return { data: true, error: null }
      return { data: "audit-id", error: null }
    })

    await expect(handler(context(request(), route, { email: "usado@example.test" }, rpc))).rejects.toMatchObject({
      status: 409,
      message: "Ya existe una cuenta con ese email",
    })
    expect(rpc).toHaveBeenCalledWith("api_account_email_in_use", { account_email: "usado@example.test", except_account: "taller-account" })
    expect(updateUserById).not.toHaveBeenCalled()
    expect(rpc).toHaveBeenLastCalledWith("api_record_workshop_account_event", {
      target: "taller-account",
      action_name: "email_changed_by_administrator",
      event_outcome: "fallido",
      event_details: { reason: "duplicate_email" },
    })
  })

  it("maps a unique-constraint Auth failure to 409 as a fallback", async () => {
    const updateUserById = vi.fn().mockResolvedValue({ error: { message: 'duplicate key value violates unique constraint "users_email_partial_key"' } })
    createAuthAdmin.mockResolvedValue({ auth: { admin: { updateUserById } } })
    const rpc = vi.fn(async (name: string) => {
      if (name === "api_authorize_workshop_account") return { data: { data: target, error: null }, error: null }
      if (name === "api_account_email_in_use") return { data: false, error: null }
      return { data: "audit-id", error: null }
    })
    await expect(handler(context(request(), route, { email: "otro@example.test" }, rpc))).rejects.toMatchObject({ status: 409 })
  })

  it("maps a unique Auth failure without the word duplicate to 409", async () => {
    const updateUserById = vi.fn().mockResolvedValue({ error: { message: "unique violation" } })
    createAuthAdmin.mockResolvedValue({ auth: { admin: { updateUserById } } })
    const rpc = vi.fn(async (name: string) => {
      if (name === "api_authorize_workshop_account") return { data: { data: target, error: null }, error: null }
      if (name === "api_account_email_in_use") return { data: false, error: null }
      return { data: "audit-id", error: null }
    })
    await expect(handler(context(request(), route, { email: "otro@example.test" }, rpc))).rejects.toMatchObject({ status: 409 })
  })
})
