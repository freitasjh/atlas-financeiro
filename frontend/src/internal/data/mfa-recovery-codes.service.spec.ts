// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { recoveryCodesService } from "./mfa-recovery-codes.service"
import { clearInternalTokens, INTERNAL_AUTH_ROUTES, setInternalTokens } from "./internal-http"

const ALPHABET = "abcdefghijklmnopqrstuvwxyz"
const CODES = Array.from(
  { length: 10 },
  (_, row) => Array.from({ length: 24 }, (_, column) => ALPHABET[(row + column) % 26]).join(""),
)
const SET_ID = "00000000-0000-4000-8000-000000000001"
const CODE_IDS = Array.from({ length: 10 }, (_, index) => ({
  id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
  usedAt: index === 0 ? "2026-12-15T10:00:00.000Z" : null,
}))

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  })
}

function envelope(data: unknown) {
  return { version: "v1", data }
}

let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  clearInternalTokens()
  setInternalTokens({ access: "access-aal2", refresh: "refresh-1" })
  fetchMock = vi.fn()
  vi.stubGlobal("fetch", fetchMock)
})

afterEach(() => {
  clearInternalTokens()
  vi.unstubAllGlobals()
})

describe("whenRecoveryCodesRunOverHttpV1_thenOnlySessionBearerCrossesTheWire", () => {
  it("generate posta no endpoint Nest e traduz setId/codes para a forma da tela", async () => {
    fetchMock.mockResolvedValue(json(envelope({ setId: SET_ID, codes: CODES })))

    const result = await recoveryCodesService.generate()

    expect(result).toEqual({ ok: true, data: { set_id: SET_ID, codes: CODES } })
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe(INTERNAL_AUTH_ROUTES.mfaRecoveryGenerate)
    expect(url).toContain("/auth/mfa/recovery-codes/generate")
    expect(init.method).toBe("POST")
    const headers = init.headers as Record<string, string>
    expect(headers.Authorization).toBe("Bearer access-aal2")
    expect(headers).not.toHaveProperty("apikey")
    expect(JSON.parse(init.body as string)).toEqual({})
  })

  it("status traduz usedAt e calcula low sem plaintext nem hash", async () => {
    fetchMock.mockResolvedValue(
      json(envelope({ total: 10, remaining: 9, low: false, codes: CODE_IDS })),
    )

    const result = await recoveryCodesService.status()

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.data).toEqual({
        total: 10,
        remaining: 9,
        low: false,
        codes: CODE_IDS.map((code) => ({ id: code.id, used_at: code.usedAt })),
      })
      expect(JSON.stringify(result.data)).not.toMatch(/code_hash|codeHash/)
      expect(CODES.some((code) => JSON.stringify(result.data).includes(code))).toBe(false)
    }
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe(INTERNAL_AUTH_ROUTES.mfaRecoveryStatus)
    expect(init.method).toBe("GET")
  })

  it("regenerate envia a confirmação; o 409 nomeado volta intacto", async () => {
    fetchMock.mockResolvedValue(json(envelope({ setId: SET_ID, codes: CODES })))

    const result = await recoveryCodesService.regenerate("REVOGAR_CODIGOS_ATUAIS")

    expect(result).toEqual({ ok: true, data: { set_id: SET_ID, codes: CODES } })
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe(INTERNAL_AUTH_ROUTES.mfaRecoveryRegenerate)
    expect(JSON.parse(init.body as string)).toEqual({ confirmation: "REVOGAR_CODIGOS_ATUAIS" })

    fetchMock.mockResolvedValue(
      json({ version: "v1", error: "mfa-recovery-confirmation-required" }, 409),
    )
    const conflict = await recoveryCodesService.regenerate("ERRADO")
    expect(conflict).toEqual({ ok: false, error: "mfa-recovery-confirmation-required", status: 409 })
  })

  it("conflito de set ativo (409) e negação 403 nomeada sobrevivem ao cliente", async () => {
    fetchMock.mockResolvedValue(
      json({ version: "v1", error: "mfa-recovery-active-set-conflict" }, 409),
    )
    expect(await recoveryCodesService.generate()).toEqual({
      ok: false,
      error: "mfa-recovery-active-set-conflict",
      status: 409,
    })

    // F-01: operador inactive/sem papel via HTTP real nega com 403 nomeado
    // (`denied`/`operator-not-admin`), nunca 401 esperado à força.
    fetchMock.mockResolvedValue(json({ version: "v1", error: "operator-not-admin" }, 403))
    expect(await recoveryCodesService.generate()).toEqual({
      ok: false,
      error: "operator-not-admin",
      status: 403,
    })
  })

  it("campo extra no envelope não vaza para a tela (strictObject reprova)", async () => {
    fetchMock.mockResolvedValue(
      json(envelope({ setId: SET_ID, codes: CODES, code_hash: "hash-secreto" })),
    )

    const result = await recoveryCodesService.generate()

    expect(result).toMatchObject({ ok: false, status: 200 })
    if (!result.ok) expect(result.error).not.toContain("hash-secreto")
  })

  it("falha de rede vira erro nomeado sem corpo cru", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"))

    const result = await recoveryCodesService.status()

    expect(result).toEqual({ ok: false, error: "operator-network-error", status: 0 })
  })
})
