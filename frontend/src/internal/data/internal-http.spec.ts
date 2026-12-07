// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  clearInternalTokens,
  currentInternalTokens,
  internalFetch,
  internalJson,
  INTERNAL_AUTH_ROUTES,
  loginInternalOperator,
  refreshInternalTokens,
  setInternalTokens,
  subscribeInternalAuthState,
} from "./internal-http"
import { operatorSessionEnvelope } from "@/contract/v1"

function token(payload: Record<string, unknown>): string {
  const encode = (value: unknown) =>
    btoa(JSON.stringify(value)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
  return `${encode({ alg: "ES256", kid: "k1" })}.${encode(payload)}.sig`
}

const ACCESS = token({ sub: "u-1", context: "control-plane", mfa: true, aal: "aal2" })
const REFRESHED = token({ sub: "u-1", context: "control-plane", mfa: true, aal: "aal2" })

function loginEnvelope(access = ACCESS, refresh = "refresh-1") {
  return {
    version: "v1",
    data: { accessToken: access, refreshToken: refresh, expiresIn: 900 },
  }
}

function refreshEnvelope(access = REFRESHED, refresh = "refresh-2") {
  return {
    version: "v1",
    data: { accessToken: access, refreshToken: refresh, expiresIn: 900 },
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  })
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

describe("whenLoginSucceeds_thenTokensLiveOnlyInMemory", () => {
  it("guarda access/refresh em memória e não escreve em storage", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem")
    fetchMock.mockResolvedValue(json(loginEnvelope()))

    expect(await loginInternalOperator("op@atlas.test", "segredo")).toEqual({ ok: true })
    expect(currentInternalTokens()).toEqual({ access: ACCESS, refresh: "refresh-1" })
    expect(setItem).not.toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalledWith(
      INTERNAL_AUTH_ROUTES.login,
      expect.objectContaining({ credentials: "omit", method: "POST" }),
    )
    setItem.mockRestore()
  })

  it("token de outro contexto (cliente) é recusado", async () => {
    const cliente = token({ sub: "u-1", context: "cliente", mfa: true, aal: "aal2" })
    fetchMock.mockResolvedValue(json(loginEnvelope(cliente)))

    expect(await loginInternalOperator("op@atlas.test", "segredo")).toEqual({ ok: false })
    expect(currentInternalTokens()).toBeNull()
  })

  it("401 do login não guarda sessão", async () => {
    fetchMock.mockResolvedValue(
      json({ version: "v1", error: "operator-invalid-credentials" }, 401),
    )
    expect(await loginInternalOperator("op@atlas.test", "errada")).toEqual({ ok: false })
    expect(currentInternalTokens()).toBeNull()
  })
})

describe("whenRequestReturns401_thenExactlyOneRefreshIsTried", () => {
  beforeEach(() => {
    setInternalTokens({ access: ACCESS, refresh: "refresh-1" })
  })

  it("401 ⇒ refresh ⇒ repete a chamada com o token novo", async () => {
    fetchMock
      .mockResolvedValueOnce(json({}, 401))
      .mockResolvedValueOnce(json(refreshEnvelope()))
      .mockResolvedValueOnce(json({ ok: true }))

    const response = await internalFetch(INTERNAL_AUTH_ROUTES.session)

    expect(response.status).toBe(200)
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(fetchMock.mock.calls[1]?.[0]).toBe(INTERNAL_AUTH_ROUTES.refresh)
    expect(currentInternalTokens()).toEqual({ access: REFRESHED, refresh: "refresh-2" })
  })

  it("401 persistente após 1 refresh limpa a sessão", async () => {
    fetchMock
      .mockResolvedValueOnce(json({}, 401))
      .mockResolvedValueOnce(json(refreshEnvelope()))
      .mockResolvedValueOnce(json({}, 401))

    const response = await internalFetch(INTERNAL_AUTH_ROUTES.session)

    expect(response.status).toBe(401)
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(currentInternalTokens()).toBeNull()
  })

  it("refresh recusado (400/401) limpa a sessão e devolve o 401 original", async () => {
    fetchMock
      .mockResolvedValueOnce(json({}, 401))
      .mockResolvedValueOnce(json({ version: "v1", error: "operator-refresh-reuse" }, 401))

    const response = await internalFetch(INTERNAL_AUTH_ROUTES.session)

    expect(response.status).toBe(401)
    expect(currentInternalTokens()).toBeNull()
  })

  it("refresh transitório (5xx) preserva a sessão", async () => {
    fetchMock.mockResolvedValueOnce(json({}, 401)).mockResolvedValueOnce(json({}, 503))

    const response = await internalFetch(INTERNAL_AUTH_ROUTES.session)

    expect(response.status).toBe(401)
    expect(currentInternalTokens()).toEqual({ access: ACCESS, refresh: "refresh-1" })
  })

  it("concorrentes compartilham um único refresh (single-flight)", async () => {
    fetchMock
      .mockResolvedValueOnce(json({}, 401))
      .mockResolvedValueOnce(json({}, 401))
      .mockResolvedValueOnce(json(refreshEnvelope()))
      .mockResolvedValue(json({ ok: true }))

    await Promise.all([
      internalFetch(INTERNAL_AUTH_ROUTES.session),
      internalFetch(INTERNAL_AUTH_ROUTES.session),
    ])

    const refreshCalls = fetchMock.mock.calls.filter(
      (call) => call[0] === INTERNAL_AUTH_ROUTES.refresh,
    )
    expect(refreshCalls).toHaveLength(1)
  })

  it("sem refresh em memória não há chamada de refresh", async () => {
    clearInternalTokens()
    fetchMock.mockResolvedValueOnce(json({}, 401))

    const response = await internalFetch(INTERNAL_AUTH_ROUTES.session)

    expect(response.status).toBe(401)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe("whenJsonEnvelopeIsParsed_thenErrorsAreNamedWithoutEcho", () => {
  beforeEach(() => {
    setInternalTokens({ access: ACCESS, refresh: "refresh-1" })
  })

  it("sucesso valida o schema v1", async () => {
    fetchMock.mockResolvedValue(
      json({ version: "v1", data: { id: "u-1", role: "super_admin", mfa: true, aal: "aal2" } }),
    )
    const result = await internalJson(operatorSessionEnvelope, INTERNAL_AUTH_ROUTES.session)
    expect(result).toEqual({
      ok: true,
      data: { version: "v1", data: { id: "u-1", role: "super_admin", mfa: true, aal: "aal2" } },
    })
  })

  it("erro do servidor vira rótulo do envelope, sem corpo bruto", async () => {
    fetchMock.mockResolvedValue(
      json({ version: "v1", error: "operator-mfa-code-invalid" }, 401),
    )
    const result = await internalJson(operatorSessionEnvelope, INTERNAL_AUTH_ROUTES.session)
    expect(result).toEqual({
      ok: false,
      status: 401,
      error: "operator-mfa-code-invalid",
    })
  })

  it("corpo fora do contrato vira operator-invalid-response", async () => {
    fetchMock.mockResolvedValue(json({ version: "v1", data: { id: "u-1" } }))
    const result = await internalJson(operatorSessionEnvelope, INTERNAL_AUTH_ROUTES.session)
    expect(result).toEqual({ ok: false, status: 200, error: "operator-invalid-response" })
  })

  it("falha de rede vira operator-network-error", async () => {
    fetchMock.mockRejectedValue(new Error("offline"))
    const result = await internalJson(operatorSessionEnvelope, INTERNAL_AUTH_ROUTES.session)
    expect(result).toEqual({ ok: false, status: 0, error: "operator-network-error" })
  })
})

describe("whenSessionChanges_thenSubscribersAreNotified", () => {
  it("login e limpeza notificam; refresh silencioso não; unsubscribe para de notificar", async () => {
    const listener = vi.fn()
    const unsubscribe = subscribeInternalAuthState(listener)
    fetchMock.mockResolvedValue(json(loginEnvelope()))

    await loginInternalOperator("op@atlas.test", "segredo")
    expect(listener).toHaveBeenCalledTimes(1)

    fetchMock.mockResolvedValue(json(refreshEnvelope()))
    await refreshInternalTokens()
    expect(listener).toHaveBeenCalledTimes(1)

    clearInternalTokens()
    expect(listener).toHaveBeenCalledTimes(2)

    unsubscribe()
    setInternalTokens({ access: ACCESS, refresh: "r" })
    expect(listener).toHaveBeenCalledTimes(2)
  })
})
