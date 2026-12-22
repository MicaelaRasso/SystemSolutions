// Server-side copy of the password policy in src/lib/domain/rules.ts
// (problemaContrasena). Edge code cannot import from src/, so keep both in sync.

export const MIN_PASSWORD_LENGTH = 8

/** Returns the Spanish message for the first unmet rule, or null when the password is valid. */
export const passwordPolicyProblem = (password: string): string | null => {
  if (password.length < MIN_PASSWORD_LENGTH)
    return `La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres.`
  if (!/\p{Ll}/u.test(password)) return "La contraseña debe incluir al menos una minúscula."
  if (!/\p{Lu}/u.test(password)) return "La contraseña debe incluir al menos una mayúscula."
  if (!/\d/.test(password)) return "La contraseña debe incluir al menos un número."
  if (!/[^\p{L}\p{N}\s]/u.test(password))
    return "La contraseña debe incluir al menos un carácter especial (por ejemplo ! @ # $ %)."
  return null
}
