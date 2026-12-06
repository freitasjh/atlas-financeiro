import { describe, it, expect } from "vitest"

// RF-05 — substituta nomeada: cookie `pendingAuthIntent` com sub:origem:intentId
// e TTL de 15 min, sem token cru. Zero janela sem guarda: o cookie é gravado
// pela borda no mesmo handler que valida o token.
import {
  PENDING_AUTH_INTENT_COOKIE,
  PENDING_AUTH_INTENT_TTL_SECONDS,
  buildPendingAuthIntentCookie,
  clearPendingAuthIntent,
  hasPendingAuthIntentFor,
  readPendingAuthIntent,
} from "@/lib/pending-password-setup"

const INTENT_ID = "3f2504e0-4f89-41d3-9a0c-0305e82c3301"

function fakeDoc(initial = "") {
  return { cookie: initial }
}

describe("pendingAuthIntent cookie", () => {
  it("carrega sub:origem:intentId, HttpOnly, SameSite e TTL de 15 minutos", () => {
    const cookie = buildPendingAuthIntentCookie("sub-1", "recuperacao", INTENT_ID, false)
    expect(cookie).toContain(`${PENDING_AUTH_INTENT_COOKIE}=${encodeURIComponent(`sub-1:recuperacao:${INTENT_ID}`)}`)
    expect(cookie).toContain("Path=/")
    expect(cookie).toContain("HttpOnly")
    expect(cookie).toContain("SameSite=Lax")
    expect(cookie).toContain(`Max-Age=${PENDING_AUTH_INTENT_TTL_SECONDS}`)
    expect(PENDING_AUTH_INTENT_TTL_SECONDS).toBe(15 * 60)
    expect(cookie).not.toContain("Secure")
  })

  it("marca Secure em HTTPS", () => {
    expect(buildPendingAuthIntentCookie("sub-1", "convite", INTENT_ID, true)).toContain("; Secure")
  })

  it("lê e compara apenas o mesmo dono", () => {
    const raw = `${PENDING_AUTH_INTENT_COOKIE}=${encodeURIComponent(`sub-1:convite:${INTENT_ID}`)}`
    expect(readPendingAuthIntent(raw)).toEqual({ sub: "sub-1", origem: "convite", intentId: INTENT_ID })
    expect(hasPendingAuthIntentFor(raw, "sub-1")).toBe(true)
    expect(hasPendingAuthIntentFor(raw, "sub-2")).toBe(false)
    expect(hasPendingAuthIntentFor(raw, "")).toBe(false)
    expect(hasPendingAuthIntentFor(null, "sub-1")).toBe(false)
  })

  it("rejeita cookie sem intentId, com token cru ou origem inválida", () => {
    expect(readPendingAuthIntent(`${PENDING_AUTH_INTENT_COOKIE}=sub-1`)).toBeNull()
    expect(readPendingAuthIntent(`${PENDING_AUTH_INTENT_COOKIE}=sub-1:convite`)).toBeNull()
    expect(readPendingAuthIntent(`${PENDING_AUTH_INTENT_COOKIE}=sub-1:convite:${INTENT_ID}:opaco`)).toBeNull()
    expect(readPendingAuthIntent(`${PENDING_AUTH_INTENT_COOKIE}=sub-1:outra:${INTENT_ID}`)).toBeNull()
    expect(readPendingAuthIntent(`theme=dark`)).toBeNull()
  })

  it("expira o cookie imediatamente", () => {
    const doc = fakeDoc(`${PENDING_AUTH_INTENT_COOKIE}=sub-1:convite:${INTENT_ID}`)
    clearPendingAuthIntent({ doc, secure: false })
    expect(doc.cookie).toContain(`${PENDING_AUTH_INTENT_COOKIE}=`)
    expect(doc.cookie).toContain("Max-Age=0")
  })
})
