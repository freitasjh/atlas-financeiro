// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  challengeInternalMfa,
  enrollInternalTotp,
  getInternalAccessToken,
  InternalMfaEnrollConflictError,
  listInternalMfaFactors,
  readInternalSession,
  signInInternalOperator,
  signOutInternalOperator,
  subscribeInternalAuthState,
  unenrollInternalMfaFactor,
  unenrollUnverifiedInternalTotpFactors,
  verifyInternalMfa,
  verifyInternalOperator,
} from "../internal-client"
import {
  clearInternalTokens,
  INTERNAL_AUTH_ROUTES,
  setInternalTokens,
  subscribeInternalAuthState as subscribeHttpAuth,
} from "../internal-http"

function token(payload: Record<string, unknown>): string {
  const encode = (value: unknown) =>
    btoa(JSON.stringify(value)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
  return `${encode({ alg: "ES256" })}.${encode(payload)}.sig`
}

const ACCESS = token({ sub: "u-1", context: "control-plane", mfa: true, aal: "aal2" })
const REFRESHED = token({ sub: "u-1", context: "control-plane", mfa: true, aal: "aal2" })

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  })
}

function loginEnvelope() {
  return { version: "v1", data: { accessToken: ACCESS, refreshToken: "refresh-1", expiresIn: 900 } }
}

function refreshEnvelope() {
  return {
    version: "v1",
    data: { accessToken: REFRESHED, refreshToken: "refresh-2", expiresIn: 900 },
  }
}

let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  clearInternalTokens()
  fetchMock = vi.fn()
  vi.stubGlobal("fetch", fetchMock)
})

afterEach(() => {
  clearInternalTokens()
  vi.unstubAllGlobals()
})

describe("whenSessionIsRead_thenSnapshotFeedsTheGuardCacheKey", () => {
  it("sem sessão devolve nulos", async () => {
    expect(await readInternalSession()).toEqual({ userId: null, aalKey: null })
    expect(await getInternalAccessToken()).toBeNull()
  })

  it("com sessão devolve userId e aal do access em memória", async () => {
    setInternalTokens({ access: ACCESS, refresh: "refresh-1" })
    expect(await readInternalSession()).toEqual({ userId: "u-1", aalKey: "aal2" })
    expect(await getInternalAccessToken()).toBe(ACCESS)
  })
})

describe("whenOperatorSignsIn_thenControlPlaneDecides", () => {
  it("sucesso guarda tokens e expõe evento local", async () => {
    const listener = vi.fn()
    const unsubscribe = subscribeInternalAuthState(listener)
    fetchMock.mockResolvedValue(json(loginEnvelope()))

    expect(await signInInternalOperator("op@atlas.test", "x")).toEqual({ ok: true })
    expect(await readInternalSession()).toEqual({ userId: "u-1", aalKey: "aal2" })
    expect(listener).toHaveBeenCalledTimes(1)
    unsubscribe()
  })

  it("credencial inválida vira ok=false", async () => {
    fetchMock.mockResolvedValue(json({ version: "v1", error: "operator-invalid-credentials" }, 401))
    expect(await signInInternalOperator("op@atlas.test", "x")).toEqual({ ok: false })
    expect(await getInternalAccessToken()).toBeNull()
  })

  it("signOut revoga no servidor (best-effort) e limpa a memória", async () => {
    setInternalTokens({ access: ACCESS, refresh: "refresh-1" })
    fetchMock.mockResolvedValue(json({ version: "v1", data: { revoked: true } }))

    await signOutInternalOperator()

    expect(fetchMock).toHaveBeenCalledWith(
      INTERNAL_AUTH_ROUTES.logout,
      expect.objectContaining({ method: "POST" }),
    )
    expect(await getInternalAccessToken()).toBeNull()
  })

  it("signOut sem rede ainda encerra a sessão local", async () => {
    setInternalTokens({ access: ACCESS, refresh: "refresh-1" })
    fetchMock.mockRejectedValue(new Error("offline"))

    await signOutInternalOperator()

    expect(await getInternalAccessToken()).toBeNull()
  })
})

describe("whenMfaIsUsed_thenEnvelopesAreMappedWithoutSecretsLeaking", () => {
  beforeEach(() => {
    setInternalTokens({ access: ACCESS, refresh: "refresh-1" })
  })

  it("lista só id/status/friendlyName", async () => {
    fetchMock.mockResolvedValue(
      json({
        version: "v1",
        data: [{ id: "11111111-1111-4111-8111-111111111111", status: "verified", friendlyName: "Atlas Internal" }],
      }),
    )
    expect(await listInternalMfaFactors()).toEqual([
      { id: "11111111-1111-4111-8111-111111111111", status: "verified", friendlyName: "Atlas Internal" },
    ])
  })

  it("erro de listagem vira rótulo fixo", async () => {
    fetchMock.mockResolvedValue(json({ version: "v1", error: "operator-session-denied" }, 401))
    await expect(listInternalMfaFactors()).rejects.toThrow("internal-mfa-list-failed")
  })

  it("enroll devolve fator, segredo e uri", async () => {
    fetchMock.mockResolvedValue(
      json({
        version: "v1",
        data: { factorId: "22222222-2222-4222-8222-222222222222", secret: "S3CR3T", uri: "otpauth://totp/x" },
      }),
    )
    expect(await enrollInternalTotp()).toEqual({
      factorId: "22222222-2222-4222-8222-222222222222",
      secret: "S3CR3T",
      uri: "otpauth://totp/x",
    })
  })

  it("challenge devolve o id; verify ok renova o access", async () => {
    fetchMock
      .mockResolvedValueOnce(json({ version: "v1", data: { challengeId: "44444444-4444-4444-8444-444444444444" } }))
      .mockResolvedValueOnce(json({ version: "v1", data: { verified: true, aal: "aal2" } }))
      .mockResolvedValueOnce(json(refreshEnvelope()))

    expect(await challengeInternalMfa("22222222-2222-4222-8222-222222222222")).toBe("44444444-4444-4444-8444-444444444444")
    expect(
      await verifyInternalMfa({
        factorId: "22222222-2222-4222-8222-222222222222",
        challengeId: "44444444-4444-4444-8444-444444444444",
        code: "123456",
      }),
    ).toEqual({ ok: true, refresh: "ok" })
    expect(fetchMock.mock.calls[2]?.[0]).toBe(INTERNAL_AUTH_ROUTES.refresh)
    expect(await getInternalAccessToken()).toBe(REFRESHED)
  })

  it("refresh falho após verify devolve pending e não libera access aal1 como sucesso", async () => {
    setInternalTokens({ access: ACCESS, refresh: "refresh-1" })
    fetchMock.mockImplementation(async (url: string) => {
      if (url === INTERNAL_AUTH_ROUTES.mfaVerify) {
        return json({ version: "v1", data: { verified: true, aal: "aal2" } })
      }
      return json({}, 503)
    })

    const result = await verifyInternalMfa({
      factorId: "11111111-1111-4111-8111-111111111111",
      challengeId: "44444444-4444-4444-8444-444444444444",
      code: "123456",
    })

    // Fator verificado, access ainda aal1: a tela decide, não navega.
    expect(result).toEqual({ ok: true, refresh: "pending" })
    expect(await getInternalAccessToken()).toBe(ACCESS)
    // 1 tentativa + 1 retry forçado.
    expect(
      fetchMock.mock.calls.filter((call) => call[0] === INTERNAL_AUTH_ROUTES.refresh),
    ).toHaveLength(2)
  })

  it("código recusado vira ok=false sem repetir o verify", async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url === INTERNAL_AUTH_ROUTES.refresh
        ? json({ version: "v1", error: "operator-refresh-invalid" }, 401)
        : json({ version: "v1", error: "operator-mfa-code-invalid" }, 401),
    )
    expect(
      await verifyInternalMfa({ factorId: "11111111-1111-4111-8111-111111111111", challengeId: "44444444-4444-4444-8444-444444444444", code: "000000" }),
    ).toEqual({ ok: false })
    const verifyCalls = fetchMock.mock.calls.filter(
      (call) => call[0] === INTERNAL_AUTH_ROUTES.mfaVerify,
    )
    expect(verifyCalls).toHaveLength(1)
  })

  it("código fora do formato não toca a rede", async () => {
    expect(
      await verifyInternalMfa({ factorId: "11111111-1111-4111-8111-111111111111", challengeId: "44444444-4444-4444-8444-444444444444", code: "abc" }),
    ).toEqual({ ok: false })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("erro de unenroll vira rótulo fixo", async () => {
    fetchMock.mockResolvedValue(json({ version: "v1", error: "operator-mfa-factor-verified" }, 409))
    await expect(unenrollInternalMfaFactor("11111111-1111-4111-8111-111111111111")).rejects.toThrow("internal-mfa-unenroll-failed")
  })

  it("limpa só fatores unverified; falha é best-effort", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === INTERNAL_AUTH_ROUTES.mfaUnenroll) {
        return json({ version: "v1", data: { updated: true } })
      }
      return json({}, 500)
    })

    await unenrollUnverifiedInternalTotpFactors([
      { id: "33333333-3333-4333-8333-333333333333", status: "unverified", friendlyName: null },
      { id: "11111111-1111-4111-8111-111111111111", status: "verified", friendlyName: "Atlas Internal" },
    ])

    const unenrollCalls = fetchMock.mock.calls.filter(
      (call) => call[0] === INTERNAL_AUTH_ROUTES.mfaUnenroll,
    )
    expect(unenrollCalls).toHaveLength(1)
    expect(JSON.parse(String(unenrollCalls[0]?.[1]?.body))).toEqual({ factorId: "33333333-3333-4333-8333-333333333333" })
  })

  it("conflito residual limpa pendência e repete enroll exatamente uma vez", async () => {
    let enrollCalls = 0
    fetchMock.mockImplementation(async (url: string) => {
      if (url === INTERNAL_AUTH_ROUTES.mfaEnroll) {
        enrollCalls += 1
        if (enrollCalls === 1) {
          return json({ version: "v1", error: "operator-mfa-already-enrolled" }, 409)
        }
        return json({
          version: "v1",
          data: { factorId: "22222222-2222-4222-8222-222222222222", secret: "S3CR3T", uri: "otpauth://totp/x" },
        })
      }
      if (url === INTERNAL_AUTH_ROUTES.mfaFactors) {
        return json({
          version: "v1",
          data: [{ id: "33333333-3333-4333-8333-333333333333", status: "unverified", friendlyName: null }],
        })
      }
      return json({ version: "v1", data: { updated: true } })
    })

    expect(await enrollInternalTotp()).toEqual({
      factorId: "22222222-2222-4222-8222-222222222222",
      secret: "S3CR3T",
      uri: "otpauth://totp/x",
    })
    expect(enrollCalls).toBe(2)
  })

  it("conflito persistente falha com erro tipado, sem loop", async () => {
    let enrollCalls = 0
    fetchMock.mockImplementation(async (url: string) => {
      if (url === INTERNAL_AUTH_ROUTES.mfaEnroll) {
        enrollCalls += 1
        return json({ version: "v1", error: "operator-mfa-already-enrolled" }, 409)
      }
      return json({ version: "v1", data: [] })
    })

    await expect(enrollInternalTotp()).rejects.toBeInstanceOf(InternalMfaEnrollConflictError)
    expect(enrollCalls).toBe(2)
  })

  it("chamadas concorrentes compartilham um único POST de enroll", async () => {
    let resolveEnroll!: (value: Response) => void
    fetchMock.mockReturnValue(
      new Promise<Response>((resolve) => {
        resolveEnroll = resolve
      }),
    )

    const first = enrollInternalTotp()
    const second = enrollInternalTotp()
    expect(fetchMock).toHaveBeenCalledTimes(1)

    resolveEnroll(
      json({ version: "v1", data: { factorId: "22222222-2222-4222-8222-222222222222", secret: "S", uri: "otpauth://x" } }),
    )
    const [a, b] = await Promise.all([first, second])
    expect(a).toEqual(b)
  })
})

describe("whenAuthStateChanges_thenTheSameLocalEventIsExposed", () => {
  it("a fachada reexporta o mesmo subscribe do client HTTP", () => {
    expect(subscribeInternalAuthState).toBe(subscribeHttpAuth)
  })
})

describe("whenSessionWireIsRead_thenTheEnvelopeIsUnwrappedForTheGate", () => {
  it("verifyInternalOperator devolve a sessão (não o envelope)", async () => {
    setInternalTokens({ access: ACCESS, refresh: "refresh-1" })
    fetchMock.mockResolvedValue(
      json({
        version: "v1",
        data: { id: "u-1", role: "super_admin", mfa: true, aal: "aal2" },
      }),
    )
    expect(await verifyInternalOperator()).toEqual({
      status: 200,
      body: { id: "u-1", role: "super_admin", mfa: true, aal: "aal2" },
      failure: null,
    })
  })

  it("corpo fora do contrato passa cru para o veredito fechar em error", async () => {
    setInternalTokens({ access: ACCESS, refresh: "refresh-1" })
    fetchMock.mockResolvedValue(json({ version: "v1", data: { id: "u-1" } }))
    const wire = await verifyInternalOperator()
    expect(wire.status).toBe(200)
    expect(wire.body).toEqual({ version: "v1", data: { id: "u-1" } })
  })
})

describe("whenSessionReturns403_thenOneRefreshIsTriedBeforeDenying", () => {
  beforeEach(() => {
    setInternalTokens({ access: ACCESS, refresh: "refresh-1" })
  })

  it("403 de MFA pendente ⇒ refresh ⇒ retry 200", async () => {
    fetchMock
      .mockResolvedValueOnce(json({ version: "v1", error: "operator-session-denied" }, 403))
      .mockResolvedValueOnce(json(refreshEnvelope()))
      .mockResolvedValueOnce(
        json({ version: "v1", data: { id: "u-1", role: "super_admin", mfa: true, aal: "aal2" } }),
      )

    expect(await verifyInternalOperator()).toEqual({
      status: 200,
      body: { id: "u-1", role: "super_admin", mfa: true, aal: "aal2" },
      failure: null,
    })
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it("403 com refresh recusado ⇒ 403 preservado (gate nega)", async () => {
    fetchMock
      .mockResolvedValueOnce(json({ version: "v1", error: "operator-session-denied" }, 403))
      .mockResolvedValueOnce(json({ version: "v1", error: "operator-refresh-invalid" }, 401))

    const wire = await verifyInternalOperator()
    expect(wire.status).toBe(403)
    expect(await getInternalAccessToken()).toBeNull()
  })

  it("403 persistente após refresh ⇒ 403 mantido", async () => {
    fetchMock
      .mockResolvedValueOnce(json({}, 403))
      .mockResolvedValueOnce(json(refreshEnvelope()))
      .mockResolvedValueOnce(json({}, 403))

    expect((await verifyInternalOperator()).status).toBe(403)
  })
})
