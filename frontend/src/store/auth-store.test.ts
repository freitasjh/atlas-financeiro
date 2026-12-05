// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"

import {
  clearSession,
  CLIENTE_APP_IDENTITY,
  currentSession,
  JWT_ALGORITHM,
  REFRESH_STORAGE_KEY,
  setSession,
  storedRefreshToken,
} from "@/session/session"
import { useAuthStore, SESSION_INIT_TIMEOUT_MS } from "@/store/auth-store"

function encode(value: object): string {
  return btoa(JSON.stringify(value)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

function accessToken(role = "admin"): string {
  return `${encode({ alg: JWT_ALGORITHM, typ: "JWT" })}.${encode({
    iss: CLIENTE_APP_IDENTITY.issuer,
    aud: CLIENTE_APP_IDENTITY.audience,
    context: CLIENTE_APP_IDENTITY.context,
    sub: "user-1",
    role,
  })}.assinatura`
}

function refreshBody(access = accessToken(), refresh = "refresh-novo") {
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

function resetStore() {
  useAuthStore.setState({
    status: "idle",
    user: null,
    error: null,
    initialized: false,
    reLoginRequired: false,
  })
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

describe("auth-store — boot com initSession + getMe", () => {
  beforeEach(() => {
    installMemoryStorage()
    resetStore()
    clearSession()
    localStorage.clear()
    fetchMock.mockReset()
    vi.stubGlobal("fetch", fetchMock)
  })

  afterEach(() => {
    vi.useRealTimers()
    clearSession()
    try {
      localStorage.clear()
    } catch {
      // sem storage no ambiente: nada a limpar
    }
    vi.unstubAllGlobals()
  })

  it("whenReload_thenLoginRequiredAndNoticeShown", async () => {
    await useAuthStore.getState().init()

    expect(currentSession()).toBeNull()
    expect(useAuthStore.getState().status).toBe("unauthenticated")
    expect(useAuthStore.getState().reLoginRequired).toBe(true)
    // Sem refresh salvo: nenhuma chamada de rede.
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("whenMemorySession_thenEmailComesFromMe", async () => {
    const token = accessToken("admin")
    setSession(token, "refresh-opaco")
    fetchMock.mockResolvedValue(response(200, meBody()))

    await useAuthStore.getState().init()

    expect(useAuthStore.getState().status).toBe("authenticated")
    expect(useAuthStore.getState().user).toEqual({
      id: "user-1",
      email: "voce@empresa.com.br",
      role: "admin",
    })
    expect(useAuthStore.getState().reLoginRequired).toBe(false)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toContain("/auth/me")
    expect(init.headers).toEqual({ Authorization: `Bearer ${token}` })
  })

  it("whenStoredRefreshOnly_thenSilentRefreshBeforeMe", async () => {
    const fresh = accessToken("user")
    localStorage.setItem(REFRESH_STORAGE_KEY, "refresh-salvo")
    fetchMock
      .mockResolvedValueOnce(response(200, refreshBody(fresh, "refresh-novo")))
      .mockResolvedValueOnce(
        response(200, { version: "v1", data: { id: "user-1", email: "voce@empresa.com.br", role: "user" } }),
      )

    await useAuthStore.getState().init()

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("/auth/refresh")
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain("/auth/me")
    expect(useAuthStore.getState().status).toBe("authenticated")
    expect(useAuthStore.getState().user?.email).toBe("voce@empresa.com.br")
    expect(storedRefreshToken()).toBe("refresh-novo")
  })

  it("whenMeRejectsAfterFailedRefresh_thenMemoryCleared", async () => {
    setSession(accessToken(), "refresh-revogado")
    fetchMock
      .mockResolvedValueOnce(response(401))
      .mockResolvedValueOnce(response(401))

    await useAuthStore.getState().init()

    expect(currentSession()).toBeNull()
    expect(storedRefreshToken()).toBeNull()
    expect(useAuthStore.getState().status).toBe("unauthenticated")
    expect(useAuthStore.getState().reLoginRequired).toBe(true)
  })

  it("whenNetworkFails_thenErrorStateIsRetryable", async () => {
    setSession(accessToken(), "refresh-opaco")
    fetchMock.mockRejectedValue(new Error("network failure"))

    await useAuthStore.getState().init()

    expect(useAuthStore.getState().status).toBe("error")
    expect(useAuthStore.getState().initialized).toBe(true)
    expect(useAuthStore.getState().error).toBe("Falha ao carregar sessão")
    expect(currentSession()?.refresh).toBe("refresh-opaco")
    expect(useAuthStore.getState().reLoginRequired).toBe(false)
  })

  it("whenCheckHangs_thenTimeoutMapsToFriendlyMessage", async () => {
    vi.useFakeTimers()
    setSession(accessToken(), "refresh-opaco")
    fetchMock.mockImplementation(() => new Promise(() => {}))

    const pending = useAuthStore.getState().init()
    await vi.advanceTimersByTimeAsync(SESSION_INIT_TIMEOUT_MS + 1)
    await pending

    expect(useAuthStore.getState().status).toBe("error")
    expect(useAuthStore.getState().error).toBe(
      "A verificação da sessão demorou mais que o esperado.",
    )
    expect(currentSession()).not.toBeNull()
  })

  it("whenRetryInit_thenRecoversAfterFailure", async () => {
    setSession(accessToken(), "refresh-opaco")
    fetchMock.mockRejectedValueOnce(new Error("boom"))
    await useAuthStore.getState().init()
    expect(useAuthStore.getState().status).toBe("error")

    fetchMock.mockResolvedValue(response(200, meBody()))
    await useAuthStore.getState().retryInit()

    expect(useAuthStore.getState().status).toBe("authenticated")
    expect(useAuthStore.getState().user?.email).toBe("voce@empresa.com.br")
  })

  it("whenSignOut_thenBackendLogoutBestEffortAndLocalCleared", async () => {
    setSession(accessToken(), "refresh-opaco")
    fetchMock.mockResolvedValue(response(200, { version: "v1", data: { revoked: true } }))

    await useAuthStore.getState().signOut()

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("/auth/logout")
    expect(currentSession()).toBeNull()
    expect(storedRefreshToken()).toBeNull()
    expect(useAuthStore.getState().status).toBe("unauthenticated")
  })

  it("whenSignOutOffline_thenLocalStillCleared", async () => {
    setSession(accessToken(), "refresh-opaco")
    fetchMock.mockRejectedValue(new Error("offline"))

    await expect(useAuthStore.getState().signOut()).resolves.toBeUndefined()

    expect(currentSession()).toBeNull()
    expect(storedRefreshToken()).toBeNull()
    expect(useAuthStore.getState().status).toBe("unauthenticated")
  })

  it("whenStorageInspected_thenAccessNeverPersistedOnlyRefresh", async () => {
    const token = accessToken()
    setSession(token, "refresh-opaco")
    fetchMock.mockResolvedValue(response(200, meBody()))

    await useAuthStore.getState().init()

    expect(localStorage.getItem(REFRESH_STORAGE_KEY)).toBe("refresh-opaco")
    for (let i = 0; i < localStorage.length; i += 1) {
      expect(localStorage.getItem(localStorage.key(i) as string)).not.toContain(token)
    }
  })
})
