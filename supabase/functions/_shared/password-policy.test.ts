import { describe, expect, it } from "vitest"

import { problemaContrasena } from "../../../src/lib/domain/rules.ts"
import { passwordPolicyProblem } from "./password-policy.ts"

describe("server password policy", () => {
  it("accepts a password that meets every rule", () => {
    expect(passwordPolicyProblem("Taller#2026")).toBeNull()
  })

  it.each([
    ["Ab1!", "al menos 8 caracteres"],
    ["TALLER#2026", "minúscula"],
    ["taller#2026", "mayúscula"],
    ["Taller#Movil", "número"],
    ["Taller2026", "carácter especial"],
  ])("rejects %s", (password, problem) => {
    expect(passwordPolicyProblem(password)).toContain(problem)
  })

  it("stays in sync with the front-end policy messages", () => {
    for (const password of [
      "",
      "Ab1!",
      "TALLER#2026",
      "taller#2026",
      "Taller#Movil",
      "Taller2026",
      "Taller#2026",
      "Ñandú 2026!",
    ])
      expect(passwordPolicyProblem(password)).toBe(problemaContrasena(password))
  })
})
