// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ introspect: vi.fn() }))

vi.mock("@/modules/auth/service/auth-flows.http", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/auth/service/auth-flows.http")>()
  return { ...actual, postRecoveryIntrospect: mocks.introspect }
})

import { bootstrapAuthFromHash } from "@/boot/auth-hash-bootstrap"
import { getAuthIntentProof } from "@/lib/auth-intent-session"

const INTENT_ID = "3f2504e0-4f89-41d3-9a0c-0305e82c3301"

beforeEach(() => {
  mocks.introspect.mockReset()
  mocks.introspect.mockResolvedValue({ intentId: INTENT_ID, origem: "recuperacao", expiraEm: "2026-12-06T00:15:00.000Z" })
  document.cookie = "pendingAuthIntent=; Path=/; Max-Age=0"
  window.location.hash = ""
  window.history.replaceState(null, "", "/")
})

afterEach(() => {
  window.location.hash = ""
})

describe("bootstrapAuthFromHash — ponte da borda Nest", () => {
  it("sem payload não toca na URL nem chama a borda", async () => {
    window.location.hash = "#/login"
    await bootstrapAuthFromHash(window.location.hash)
    expect(window.location.hash).toBe("#/login")
    expect(mocks.introspect).not.toHaveBeenCalled()
  })

  it("token de convite: reescreve URL ANTES de introspectar e guarda prova em memória", async () => {
    const urls: string[] = []
    mocks.introspect.mockImplementation(async () => {
      urls.push(window.location.hash)
      return { intentId: INTENT_ID, origem: "convite", expiraEm: "2026-12-06T00:15:00.000Z" }
    })
    await bootstrapAuthFromHash("#token=opaco&type=invite&retorno=%2Finternal")
    expect(urls).toEqual(["#/definir-senha?origem=convite&retorno=%2Finternal"])
    expect(window.location.hash).not.toContain("opaco")
    expect(getAuthIntentProof()).toEqual({ token: "opaco", intentId: INTENT_ID, origem: "convite" })
    expect(document.cookie).toContain("pendingAuthIntentHint=convite")
    expect(document.cookie).not.toContain("opaco")
  })

  it("link relativo da borda com ?token= na search cai na origem recuperação", async () => {
    await bootstrapAuthFromHash("#/", "?origem=recuperacao&token=opaco-2")
    expect(window.location.hash).toBe("#/definir-senha?origem=recuperacao")
    expect(mocks.introspect).toHaveBeenCalledWith("opaco-2")
  })

  it("erro de expiração no link não chama a borda e usa motivo expirado", async () => {
    await bootstrapAuthFromHash("#error=access_denied&error_code=otp_expired")
    expect(window.location.hash).toBe("#/link-expirado?motivo=expirado")
    expect(mocks.introspect).not.toHaveBeenCalled()
  })

  it("token expirado/consumido/invalido na borda vira link-expirado com motivo", async () => {
    const { AuthFlowRequestError } = await import("@/modules/auth/service/auth-flows.http")
    for (const [reason, motivo] of [
      ["expired", "expirado"],
      ["consumed", "consumido"],
      ["invalid", "invalido"],
    ] as const) {
      mocks.introspect.mockRejectedValueOnce(new AuthFlowRequestError(reason))
      await bootstrapAuthFromHash("#token=opaco&type=recovery")
      expect(window.location.hash).toBe(`#/link-expirado?motivo=${motivo}`)
    }
    expect(getAuthIntentProof()).toBeNull()
  })
})
