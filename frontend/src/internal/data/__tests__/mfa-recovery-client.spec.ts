// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { consumeRecoveryCode } from "../mfa-recovery-codes.service"
import { normalizeRecoveryCode } from "../mfa-recovery-codes"
import { readSessionIdFromAccessToken } from "../internal-token"
import {
  clearInternalTokens,
  currentInternalTokens,
  INTERNAL_AUTH_ROUTES,
  setInternalTokens,
} from "../internal-http"

function token(aal: "aal1" | "aal2"): string {
  const encode = (value: unknown) =>
    btoa(JSON.stringify(value)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
  return `${encode({ alg: "ES256" })}.${encode({
    sub: "11111111-1111-4111-8111-111111111111",
    session_id: "session-1",
    context: "control-plane",
    mfa: aal === "aal2",
    aal,
  })}.sig`
}

const AAL1 = token("aal1")
const AAL2 = token("aal2")

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  })
}

function refreshEnvelope(access: string) {
  return {
    version: "v1",
    data: { accessToken: access, refreshToken: "refresh-2", expiresIn: 900 },
  }
}

let fetchMock: ReturnType<typeof vi.fn>

function callsTo(fragment: string): Array<[string, RequestInit]> {
  return fetchMock.mock.calls.filter(([url]) =>
    String(url).includes(fragment),
  ) as Array<[string, RequestInit]>
}

beforeEach(() => {
  clearInternalTokens()
  setInternalTokens({ access: AAL1, refresh: "refresh-1" })
  fetchMock = vi.fn()
  vi.stubGlobal("fetch", fetchMock)
})

afterEach(() => {
  clearInternalTokens()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("whenConsumeRunsOverHttp_thenPromotionRotatesTheSameSession", () => {
  it("normaliza o código antes do POST e mantém a sessão após o rotate aal2", async () => {
    expect(normalizeRecoveryCode(" ABCD-EFGH IJKL ")).toBe("abcdefghijkl")
    expect(readSessionIdFromAccessToken(AAL1)).toBe("session-1")

    fetchMock.mockImplementation(async (url: string) => {
      if (String(url).includes("/auth/refresh")) return json(refreshEnvelope(AAL2))
      return json({ version: "v1", data: { ok: true, remaining: 9 } })
    })

    const outcome = await consumeRecoveryCode("ABCD-EFGH-IJKL-MNOP-QRST-UVWX")

    expect(outcome).toEqual({ ok: true, remaining: 9 })
    const [url, init] = callsTo("/auth/mfa/recovery-codes/consume")[0]
    expect(url).toBe(INTERNAL_AUTH_ROUTES.mfaRecoveryConsume)
    expect(init.method).toBe("POST")
    expect(JSON.parse(init.body as string)).toEqual({ code: "abcdefghijklmnopqrstuvwx" })
    const headers = init.headers as Record<string, string>
    expect(headers.Authorization).toBe(`Bearer ${AAL1}`)
    expect(headers).not.toHaveProperty("apikey")
    // Divergência declarada vs legado: sem descarte nem re-login — a sessão
    // do control-plane segue viva com o access aal2 rotacionado.
    expect(currentInternalTokens()?.access).toBe(AAL2)
    expect(callsTo("/auth/refresh")).toHaveLength(1)
  })

  it("ok:false traduz attempts/retry e não rotaciona", async () => {
    fetchMock.mockResolvedValue(
      json({
        version: "v1",
        data: { ok: false, error: "mfa-recovery-locked", retryAfterSeconds: 900 },
      }),
    )

    const outcome = await consumeRecoveryCode("abcdefghijklmnopqrstuvwx")

    expect(outcome).toEqual({
      ok: false,
      error: "mfa-recovery-locked",
      retry_after_seconds: 900,
    })
    expect(callsTo("/auth/refresh")).toHaveLength(0)
    expect(currentInternalTokens()?.access).toBe(AAL1)
  })

  it("ok:true sem elevação no refresh ⇒ mfa-recovery-aal-promotion-failed", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (String(url).includes("/auth/refresh")) return json(refreshEnvelope(AAL1))
      return json({ version: "v1", data: { ok: true, remaining: 9 } })
    })

    await expect(consumeRecoveryCode("abcdefghijklmnopqrstuvwx")).resolves.toEqual({
      ok: false,
      error: "mfa-recovery-aal-promotion-failed",
    })
  })

  it("falha transitória no refresh tem 1 retry e promove", async () => {
    let refreshAttempts = 0
    fetchMock.mockImplementation(async (url: string) => {
      if (String(url).includes("/auth/refresh")) {
        refreshAttempts += 1
        if (refreshAttempts === 1) throw new TypeError("fetch failed")
        return json(refreshEnvelope(AAL2))
      }
      return json({ version: "v1", data: { ok: true, remaining: 9 } })
    })

    await expect(consumeRecoveryCode("abcdefghijklmnopqrstuvwx")).resolves.toEqual({
      ok: true,
      remaining: 9,
    })
    expect(callsTo("/auth/refresh")).toHaveLength(2)
  })

  it("refresh recusado (login-required) ⇒ promoção falha fechado, sem cair para outro caminho", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (String(url).includes("/auth/refresh")) {
        return json({ version: "v1", error: "operator-unauthenticated" }, 401)
      }
      return json({ version: "v1", data: { ok: true, remaining: 9 } })
    })

    await expect(consumeRecoveryCode("abcdefghijklmnopqrstuvwx")).resolves.toEqual({
      ok: false,
      error: "mfa-recovery-aal-promotion-failed",
    })
    // O próprio refresh limpa a sessão recusada; o consume não toca rede extra.
    expect(fetchMock.mock.calls.every(([url]) => !String(url).includes("/functions/v1"))).toBe(true)
  })

  it("negação 403 nomeada (sem papel/inactive) volta como outcome, sem refresh", async () => {
    fetchMock.mockResolvedValue(json({ version: "v1", error: "operator-not-admin" }, 403))

    const outcome = await consumeRecoveryCode("abcdefghijklmnopqrstuvwx")

    expect(outcome).toEqual({ ok: false, error: "operator-not-admin" })
    expect(callsTo("/auth/refresh")).toHaveLength(0)
  })

  it("código vazio não toca a rede", async () => {
    const outcome = await consumeRecoveryCode("  --  ")

    expect(outcome).toEqual({ ok: false, error: "mfa-recovery-code-invalid" })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("nenhum código/token é gravado no console", async () => {
    const spies = (["log", "info", "warn", "error"] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation(() => undefined),
    )
    fetchMock.mockImplementation(async (url: string) => {
      if (String(url).includes("/auth/refresh")) return json(refreshEnvelope(AAL2))
      return json({ version: "v1", data: { ok: true, remaining: 9 } })
    })
    try {
      await consumeRecoveryCode("abcdefghijklmnopqrstuvwx")
      for (const spy of spies) {
        for (const args of spy.mock.calls) {
          const text = args.map(String).join(" ")
          expect(text).not.toMatch(/abcdefghijklmnopqrstuvwx|session-1|Bearer/)
        }
      }
    } finally {
      spies.forEach((spy) => spy.mockRestore())
    }
  })
})
