// @vitest-environment happy-dom
// Fechamento de sessão (HITL 2026-12-05): access em memória, refresh opaco em
// localStorage, refresh silencioso no boot, retry em 401, logout best-effort.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"

import {
  clearSession,
  CLIENTE_APP_IDENTITY,
  currentSession,
  fetchWithAuth,
  getMe,
  initSession,
  JWT_ALGORITHM,
  login,
  logout,
  REFRESH_STORAGE_KEY,
  refreshSession,
  storedRefreshToken,
} from "@/session/session"

function encode(value: object): string {
  return btoa(JSON.stringify(value)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

function accessToken(sub = "user-1", role = "admin"): string {
  return `${encode({ alg: JWT_ALGORITHM, typ: "JWT" })}.${encode({
    iss: CLIENTE_APP_IDENTITY.issuer,
    aud: CLIENTE_APP_IDENTITY.audience,
    context: CLIENTE_APP_IDENTITY.context,
    sub,
    role,
  })}.assinatura`
}

function otherAppToken(): string {
  return `${encode({ alg: JWT_ALGORITHM, typ: "JWT" })}.${encode({
    iss: "outro",
    aud: "outra-api",
    context: "control-plane",
    sub: "user-1",
    role: "admin",
  })}.assinatura`
}

function loginBody(access = accessToken(), refresh = "refresh-novo") {
  return { version: "v1", data: { accessToken: access, refreshToken: refresh, expiresIn: 900 } }
}

function meBody() {
  return { version: "v1", data: { id: "user-1", email: "voce@empresa.com.br", role: "admin" } }
}

function response(status: number, body: unknown = {}): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    json: async () => body,
  } as unknown as Response
}

const fetchMock = vi.fn()

/** happy-dom 21 não expõe o global: espelho em memória por teste. */
function installMemoryStorage(): void {
  const store = new Map<string, string>()
  vi.stubGlobal("localStorage", {
    get length() {
      return store.size
    },
    key: (index: number) => [...store.keys()][index] ?? null,
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, String(value))
    },
    removeItem: (key: string) => {
      store.delete(key)
    },
    clear: () => {
      store.clear()
    },
  })
}

describe("session — fechamento (HITL 2026-12-05)", () => {
  beforeEach(() => {
    installMemoryStorage()
    clearSession()
    localStorage.clear()
    fetchMock.mockReset()
    vi.stubGlobal("fetch", fetchMock)
  })

  afterEach(() => {
    clearSession()
    try {
      localStorage.clear()
    } catch {
      // sem storage no ambiente: nada a limpar
    }
    vi.unstubAllGlobals()
  })

  it("login grava access só em memória e refresh opaco em localStorage", async () => {
    const access = accessToken()
    fetchMock.mockResolvedValue(response(200, loginBody(access, "refresh-opaco")))

    await expect(
      login("voce@empresa.com.br", "senha12345678"),
    ).resolves.toEqual({ ok: true })

    expect(currentSession()).toEqual({ access, refresh: "refresh-opaco" })
    expect(storedRefreshToken()).toBe("refresh-opaco")
    expect(localStorage.getItem(REFRESH_STORAGE_KEY)).toBe("refresh-opaco")
    // Access nunca persiste: nenhuma chave guarda o token.
    for (let i = 0; i < localStorage.length; i += 1) {
      expect(localStorage.getItem(localStorage.key(i) as string)).not.toContain(access)
    }
  })

  it("refreshSession gira os dois tokens e atualiza o espelho persistido", async () => {
    const first = accessToken()
    const rotated = accessToken("user-1", "user")
    localStorage.setItem(REFRESH_STORAGE_KEY, "refresh-antigo")
    fetchMock.mockResolvedValue(response(200, loginBody(rotated, "refresh-novo")))

    await expect(refreshSession()).resolves.toEqual({ ok: true })

    expect(currentSession()).toEqual({ access: rotated, refresh: "refresh-novo" })
    expect(storedRefreshToken()).toBe("refresh-novo")
    expect(first).not.toBe(rotated)
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toContain("/auth/refresh")
    expect(JSON.parse(String(init.body))).toEqual({ refreshToken: "refresh-antigo" })
  })

  it("refresh inválido limpa memória + localStorage", async () => {
    localStorage.setItem(REFRESH_STORAGE_KEY, "refresh-revogado")
    fetchMock.mockResolvedValue(response(200, loginBody(otherAppToken(), "refresh-x")))

    await expect(refreshSession()).resolves.toEqual({ ok: false, reason: "login-required" })

    expect(currentSession()).toBeNull()
    expect(storedRefreshToken()).toBeNull()
  })

  it("refresh 429 preserva a sessão (transitório, guard oferece retry)", async () => {
    localStorage.setItem(REFRESH_STORAGE_KEY, "refresh-salvo")
    fetchMock.mockResolvedValue(response(429))

    await expect(refreshSession()).resolves.toEqual({ ok: false, reason: "network-error" })

    expect(storedRefreshToken()).toBe("refresh-salvo")
  })

  it("fetchWithAuth injeta Bearer, em 401 tenta 1 refresh e repete", async () => {
    const stale = accessToken()
    const fresh = accessToken("user-1", "user")
    localStorage.setItem(REFRESH_STORAGE_KEY, "refresh-salvo")
    fetchMock
      .mockResolvedValueOnce(response(401))
      .mockResolvedValueOnce(response(200, loginBody(fresh, "refresh-novo")))
      .mockResolvedValueOnce(response(200, { version: "v1", data: [] }))

    const result = await fetchWithAuth("http://localhost:3001/categories", { method: "GET" })

    expect(result.status).toBe(200)
    expect(fetchMock).toHaveBeenCalledTimes(3)
    const retryInit = fetchMock.mock.calls[2]?.[1] as RequestInit
    expect((retryInit.headers as Record<string, string>).Authorization).toBe(`Bearer ${fresh}`)
    expect(storedRefreshToken()).toBe("refresh-novo")
    expect(stale).not.toBe(fresh)
  })

  it("401 persistente após refresh limpa tudo", async () => {
    localStorage.setItem(REFRESH_STORAGE_KEY, "refresh-salvo")
    fetchMock
      .mockResolvedValueOnce(response(401))
      .mockResolvedValueOnce(response(200, loginBody()))
      .mockResolvedValueOnce(response(401))

    const result = await fetchWithAuth("http://localhost:3001/categories", { method: "GET" })

    expect(result.status).toBe(401)
    expect(currentSession()).toBeNull()
    expect(storedRefreshToken()).toBeNull()
  })

  it("getMe devolve id/email/role reais do contrato", async () => {
    localStorage.setItem(REFRESH_STORAGE_KEY, "refresh-salvo")
    const fresh = accessToken()
    fetchMock
      .mockResolvedValueOnce(response(401))
      .mockResolvedValueOnce(response(200, loginBody(fresh, "refresh-novo")))
      .mockResolvedValueOnce(response(200, meBody()))

    // Sem memória: o wrapper restaura via refresh silencioso antes do /me.
    await expect(getMe()).resolves.toEqual({
      ok: true,
      me: { id: "user-1", email: "voce@empresa.com.br", role: "admin" },
    })
    expect(fetchMock.mock.calls[2]?.[0]).toContain("/auth/me")
  })

  it("logout revoga no backend (best-effort) e limpa memória + localStorage", async () => {
    localStorage.setItem(REFRESH_STORAGE_KEY, "refresh-salvo")
    const fresh = accessToken()
    fetchMock
      .mockResolvedValueOnce(response(200, loginBody(fresh, "refresh-novo")))
      .mockResolvedValueOnce(response(200, { version: "v1", data: { revoked: true } }))

    await refreshSession()
    await logout()

    const [url, init] = fetchMock.mock.calls[1] as [string, RequestInit]
    expect(url).toContain("/auth/logout")
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${fresh}`)
    expect(JSON.parse(String(init.body))).toEqual({ refreshToken: "refresh-novo" })
    expect(currentSession()).toBeNull()
    expect(storedRefreshToken()).toBeNull()
  })

  it("logout sem rede ainda encerra a sessão local", async () => {
    localStorage.setItem(REFRESH_STORAGE_KEY, "refresh-salvo")
    fetchMock.mockResolvedValueOnce(response(200, loginBody()))
    await refreshSession()
    fetchMock.mockRejectedValueOnce(new Error("offline"))

    await expect(logout()).resolves.toBeUndefined()

    expect(currentSession()).toBeNull()
    expect(storedRefreshToken()).toBeNull()
  })

  it("refresh concorrente (boot LoginPage + RequireSession): 1 fetch, ambos ok, sequencial usa giro", async () => {
    const fresh = accessToken()
    const rotated = accessToken("user-1", "user")
    localStorage.setItem(REFRESH_STORAGE_KEY, "refresh-salvo")
    let resolveFirst!: (value: Response) => void
    fetchMock.mockImplementationOnce(
      () => new Promise<Response>((resolve) => { resolveFirst = resolve }),
    )
    fetchMock.mockImplementationOnce(async () => response(200, loginBody(rotated, "refresh-girado")))

    const [first, second] = await Promise.all([
      (() => { const p = refreshSession(); resolveFirst(response(200, loginBody(fresh, "refresh-novo"))); return p })(),
      refreshSession(),
    ])

    expect(first).toEqual({ ok: true })
    expect(second).toEqual({ ok: true })
    const refreshCalls = fetchMock.mock.calls.filter(([url]) => String(url).includes("/auth/refresh"))
    expect(refreshCalls).toHaveLength(1)

    await expect(refreshSession()).resolves.toEqual({ ok: true })
    const refreshCallsAfter = fetchMock.mock.calls.filter(([url]) => String(url).includes("/auth/refresh"))
    expect(refreshCallsAfter).toHaveLength(2)
    const [, secondInit] = fetchMock.mock.calls[1] as [string, RequestInit]
    expect(JSON.parse(String(secondInit.body))).toEqual({ refreshToken: "refresh-novo" })
    expect(storedRefreshToken()).toBe("refresh-girado")
  })

  it("initSession sem refresh exige login sem chamar rede", async () => {
    await expect(initSession()).resolves.toEqual({ status: "login-required" })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("F5 simulado: memória zerada + refresh salvo → silencioso restaura", async () => {
    const fresh = accessToken()
    localStorage.setItem(REFRESH_STORAGE_KEY, "refresh-salvo")
    fetchMock.mockResolvedValue(response(200, loginBody(fresh, "refresh-novo")))

    // F5 = módulo recarregado: importa cópia limpa, storage sobrevive.
    vi.resetModules()
    const reloaded = await import("@/session/session")
    await expect(reloaded.initSession()).resolves.toEqual({ status: "authenticated" })

    expect(reloaded.currentSession()).toEqual({ access: fresh, refresh: "refresh-novo" })
    expect(fetchMock.mock.calls[0]?.[0]).toContain("/auth/refresh")
  })
})
