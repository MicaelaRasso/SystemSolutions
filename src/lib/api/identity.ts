import { z } from "zod"

import type { EdgeAccessClient } from "../services/edge"
import { browserSupabase, type BrowserSupabaseClient } from "../services/edge-transport"
import { ServiceError } from "../services/contracts"
import { accountDtoSchema, edgeContextResponseSchema } from "./contracts"

export const identityQueryKeys = {
  context: () => ["edge", "identity", "context"] as const,
}

export const identityInvalidations = [["edge"]] as const

export function createIdentityApi(
  edge: EdgeAccessClient,
  auth: () => BrowserSupabaseClient = browserSupabase,
) {
  const json = (value: unknown) => JSON.stringify(value)

  return {
    context: () => edge.request("context", edgeContextResponseSchema),
    mobileWorkshops: {
      /** El Administrador cambia el correo al instante (sin verificación); cierra la sesión de la tablet. */
      changeEmail: (id: string, email: string) =>
        edge.request(`mobile-workshops/${id}/email`, z.object({ changed: z.literal(true) }), {
          method: "POST",
          body: json({ email: email.trim() }),
        }),
      deleteAccount: (id: string) =>
        edge.request(`mobile-workshops/${id}/account`, z.object({ deleted: z.literal(true), audit_logged: z.boolean() }), {
          method: "DELETE",
        }),
    },
    administrators: {
      list: () => edge.request("accounts/administrators", accountDtoSchema.array()),
      create: ({ password, ...data }: {
        email: string
        nombre: string
        apellido: string
        rol: "administrador_regular" | "super_administrador"
        password?: string
      }) => edge.request("accounts/administrators", accountDtoSchema, {
        method: "POST",
        // Con contraseña la cuenta queda activa sin enviar correo; sin ella, se invita por email.
        body: json(password ? { ...data, password } : data),
      }),
      setActive: (id: string, active: boolean) => edge.request(`accounts/administrators/${id}`, accountDtoSchema, {
        method: "PATCH",
        body: json({ activo: active }),
      }),
      delete: (id: string) => edge.request(`accounts/administrators/${id}`, z.object({ deleted: z.literal(true), audit_logged: z.boolean() }), {
        method: "DELETE",
      }),
      resendInvitation: (id: string) => edge.request(`accounts/${id}/invitation/resend`, z.object({ sent: z.boolean() }), {
        method: "POST",
        body: "{}",
      }),
      recoverLostEmail: (id: string, data: { email: string; verificationReference: string }) =>
        edge.request(`accounts/${id}/email-recovery`, z.object({ verificationRequired: z.boolean() }), {
          method: "POST",
          body: json({ email: data.email, verification_reference: data.verificationReference }),
        }),
    },
    setAccountPassword: (accountId: string, password: string) =>
      edge.request(`accounts/${accountId}/password`, z.object({ updated: z.literal(true) }), {
        method: "POST",
        body: json({ password }),
      }),
    triggerPasswordRecovery: (accountId: string) => edge.request(`accounts/${accountId}/recovery`, z.object({ sent: z.boolean() }), {
      method: "POST",
      body: "{}",
    }),
    requestPasswordReset: async (email: string, redirectTo?: string) => {
      const { error } = await auth().auth.resetPasswordForEmail(email.trim(),
        redirectTo ? { redirectTo } : undefined,
      )
      // Keep the response independent of account existence. Supabase's Auth
      // endpoint also applies its configured rate limits and email expiry.
      if (error) throw new ServiceError("No se pudo procesar la solicitud de recuperación", "invalid")
      return { requested: true as const }
    },
    changePassword: async (email: string, currentPassword: string, newPassword: string) => {
      // Re-authenticate with the current password so an unattended session
      // cannot be used to take over the account.
      const { error: signInError } = await auth().auth.signInWithPassword({
        email: email.trim(),
        password: currentPassword,
      })
      if (signInError) throw new ServiceError("La contraseña actual no es correcta", "invalid")
      const { error } = await auth().auth.updateUser({ password: newPassword })
      if (error) {
        const samePassword = (error as { code?: string }).code === "same_password"
        throw new ServiceError(
          samePassword
            ? "La contraseña nueva debe ser distinta a la actual"
            : "No se pudo actualizar la contraseña",
          "invalid",
        )
      }
      return { changed: true as const }
    },
    requestEmailChange: async (email: string, redirectTo?: string) => {
      await edge.request("account-security/email-change", z.string(), {
        method: "PUT",
        body: json({ email: email.trim() }),
      })
      const { error } = redirectTo
        ? await auth().auth.updateUser({ email: email.trim() }, { emailRedirectTo: redirectTo })
        : await auth().auth.updateUser({ email: email.trim() })
      if (error) throw new ServiceError("No se pudo iniciar el cambio de email", "invalid")
      // Supabase sends its configured confirmation messages to the old and
      // new addresses. The account email changes only after verification.
      return { verificationRequired: true as const }
    },
  }
}

export type IdentityApi = ReturnType<typeof createIdentityApi>
