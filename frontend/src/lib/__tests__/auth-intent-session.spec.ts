import { beforeEach, describe, expect, it } from "vitest"

import {
  AUTH_INTENT_HINT_COOKIE,
  clearAuthIntentHint,
  clearAuthIntentProof,
  getAuthIntentProof,
  hasAuthIntentHint,
  setAuthIntentProof,
  writeAuthIntentHint,
} from "@/lib/auth-intent-session"

// RF-05 — prova do link em memória: nunca cookie, storage ou URL persistida.
beforeEach(() => {
  clearAuthIntentProof()
  clearAuthIntentHint()
})

describe("auth-intent-session", () => {
  it("começa sem prova", () => {
    expect(getAuthIntentProof()).toBeNull()
  })

  it("guarda intentId/origem/token somente em memória", () => {
    setAuthIntentProof({
      intentId: "3f2504e0-4f89-41d3-9a0c-0305e82c3301",
      origem: "recuperacao",
      token: "opaco-xyz",
    })
    expect(getAuthIntentProof()).toEqual({
      intentId: "3f2504e0-4f89-41d3-9a0c-0305e82c3301",
      origem: "recuperacao",
      token: "opaco-xyz",
    })
    expect(document.cookie).not.toContain("opaco-xyz")
    expect(JSON.stringify(window.localStorage ?? {})).not.toContain("opaco-xyz")
    expect(JSON.stringify(window.sessionStorage ?? {})).not.toContain("opaco-xyz")
  })

  it("dica de UX não contém token, sub ou intentId", () => {
    expect(hasAuthIntentHint()).toBe(false)
    writeAuthIntentHint("recuperacao")
    expect(hasAuthIntentHint()).toBe(true)
    expect(document.cookie).toContain(`${AUTH_INTENT_HINT_COOKIE}=recuperacao`)
    expect(document.cookie).not.toContain("opaco-xyz")
    expect(document.cookie).not.toContain("intentId")
    clearAuthIntentHint()
    expect(hasAuthIntentHint()).toBe(false)
  })

  it("limpa a prova após o consumo", () => {
    setAuthIntentProof({ intentId: "id", origem: "convite", token: "opaco" })
    clearAuthIntentProof()
    expect(getAuthIntentProof()).toBeNull()
  })
})
