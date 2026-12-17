import {
  checkResponse,
  loginRequest,
  loginResponse,
  logoutRequest,
  meEnvelope,
  refreshRequest,
  refreshResponse,
} from "@/contract/v1"

export const JWT_ALGORITHM = 'ES256' as const

export const APP_CONTEXTS = {
  cliente: 'cliente',
  controlPlane: 'control-plane',
} as const

export type AppContext = (typeof APP_CONTEXTS)[keyof typeof APP_CONTEXTS]

export interface AppIdentity {
  context: AppContext
  issuer: string
  audience: string
}

/** Identidade pública esperada no access token; valores vêm do ambiente. */
export const CLIENTE_APP_IDENTITY: AppIdentity = {
  context: APP_CONTEXTS.cliente,
  issuer: (import.meta.env.VITE_CLIENTE_JWT_ISSUER as string | undefined) ?? 'atlas-cliente',
  audience: (import.meta.env.VITE_CLIENTE_JWT_AUDIENCE as string | undefined) ?? 'atlas-cliente-api',
}

/** Base única da API Nest do app cliente (env → dev :3001 → same-origin). */
export const API_BASE =
  (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ??
  (import.meta.env.DEV ? 'http://localhost:3001' : '')

/** Únicas rotas de auth do contrato v1 (ADR-001 §3 + fechamento de sessão). */
export const AUTH_ROUTES = {
  login: `${API_BASE}/auth/login`,
  refresh: `${API_BASE}/auth/refresh`,
  check: `${API_BASE}/auth/check`,
  me: `${API_BASE}/auth/me`,
  logout: `${API_BASE}/auth/logout`,
} as const

/**
 * Única chave persistida (HITL 2026-12-05): só o refresh opaco vai ao
 * localStorage. O access nunca persiste — vive só na variável de módulo.
 */
export const REFRESH_STORAGE_KEY = 'atlas-cliente-refresh'

function storage(): Storage | null {
  try {
    // happy-dom 21 não expõe o global; lookup dinâmico cobre browser + stub.
    const candidate = (globalThis as { localStorage?: Storage | undefined }).localStorage
    return candidate ?? null
  } catch {
    return null
  }
}

/** Refresh opaco salvo (sobrevive ao F5); access nunca aparece aqui. */
export function storedRefreshToken(): string | null {
  return storage()?.getItem(REFRESH_STORAGE_KEY) ?? null
}

function writeStoredRefresh(token: string | null): void {
  const store = storage()
  if (!store) return
  if (token) store.setItem(REFRESH_STORAGE_KEY, token)
  else store.removeItem(REFRESH_STORAGE_KEY)
}

interface MemorySession {
  access: string
  refresh: string | null
}

// Estado de módulo: volta vazio a cada reload. Só o refresh opaco persiste
// (REFRESH_STORAGE_KEY); o F5 restaura a sessão via `initSession()`.
// Single-flight: concorrentes do boot (LoginPage + RequireSession) partilham
// a mesma Promise — 1 fetch com o refresh opaco, sem reuso que revoga a família.
let memory: MemorySession | null = null
let inflightRefresh: Promise<RefreshResult> | null = null

export function setSession(access: string, refresh: string | null = null): void {
  memory = { access, refresh }
  // Sincroniza o espelho persistido: string gira, null remove (sem refresh
  // obsoleto resgatável). Access nunca é escrito.
  writeStoredRefresh(refresh)
}

export function currentSession(): Readonly<MemorySession> | null {
  return memory
}

export function authorizationHeader(): string | null {
  return memory ? `Bearer ${memory.access}` : null
}

export function clearSession(): void {
  memory = null
  inflightRefresh = null
  writeStoredRefresh(null)
}

export type UnauthorizedResult = 'login-required'

// 401 do mesmo app: limpa memória + refresh persistido e exige login.
export function onUnauthorized(): UnauthorizedResult {
  clearSession()
  return 'login-required'
}

// 403 = RBAC negado: nenhuma tentativa de renovação.
export function onForbidden(): void {
  return
}

export type LoginResult =
  | { ok: true }
  | {
      ok: false
      status: number | null
      reason: 'invalid-credentials' | 'too-many-attempts' | 'network-error'
    }

export type CheckResult =
  | { ok: true; role: string }
  | { ok: false; reason: 'login-required' | 'network-error' }

/** Login no contrato v1: tokens voltam e ficam só na variável de módulo. */
export async function login(email: string, password: string): Promise<LoginResult> {
  const request = loginRequest.safeParse({ email, password })
  if (!request.success) return { ok: false, status: 400, reason: 'invalid-credentials' }

  try {
    const response = await fetch(AUTH_ROUTES.login, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'omit',
      body: JSON.stringify(request.data),
    })

    if (response.status === 429) return { ok: false, status: 429, reason: 'too-many-attempts' }
    if (response.status === 400 || response.status === 401) {
      onUnauthorized()
      return { ok: false, status: response.status, reason: 'invalid-credentials' }
    }
    if (!response.ok) return { ok: false, status: response.status, reason: 'network-error' }

    const parsed = loginResponse.safeParse(await response.json())
    if (
      !parsed.success ||
      !tokenMatchesApp(parsed.data.data.accessToken, CLIENTE_APP_IDENTITY)
    ) {
      clearSession()
      return { ok: false, status: response.status, reason: 'invalid-credentials' }
    }
    setSession(parsed.data.data.accessToken, parsed.data.data.refreshToken)
    return { ok: true }
  } catch {
    return { ok: false, status: null, reason: 'network-error' }
  }
}

export type RefreshResult =
  | { ok: true }
  | { ok: false; reason: 'login-required' | 'network-error' }

/**
 * `POST /auth/refresh` com o refresh salvo (localStorage, fallback memória).
 * Gira os dois tokens; falha de credencial limpa tudo, 429/5xx preserva
 * (transitório — o guard oferece retry sem derrubar a sessão).
 */
export async function refreshSession(): Promise<RefreshResult> {
  if (inflightRefresh) return inflightRefresh
  const run = (async (): Promise<RefreshResult> => {
    const stored = storedRefreshToken() ?? memory?.refresh ?? null
  if (!stored) {
    onUnauthorized()
    return { ok: false, reason: 'login-required' }
  }
  const request = refreshRequest.safeParse({ refreshToken: stored })
  if (!request.success) {
    onUnauthorized()
    return { ok: false, reason: 'login-required' }
  }

  try {
    const response = await fetch(AUTH_ROUTES.refresh, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'omit',
      body: JSON.stringify(request.data),
    })

    if (response.status === 429 || (response.status >= 500 && response.status < 600)) {
      return { ok: false, reason: 'network-error' }
    }
    if (!response.ok) {
      onUnauthorized()
      return { ok: false, reason: 'login-required' }
    }

    const parsed = refreshResponse.safeParse(await response.json())
    if (
      !parsed.success ||
      !tokenMatchesApp(parsed.data.data.accessToken, CLIENTE_APP_IDENTITY)
    ) {
      clearSession()
      return { ok: false, reason: 'login-required' }
    }
    setSession(parsed.data.data.accessToken, parsed.data.data.refreshToken)
    return { ok: true }
  } catch {
    return { ok: false, reason: 'network-error' }
  }
  })()
  inflightRefresh = run
  try {
    return await run
  } finally {
    inflightRefresh = null
  }
}

function mergeHeaders(
  source: RequestInit['headers'],
  access: string | null,
): Record<string, string> {
  const headers: Record<string, string> = {}
  if (source instanceof Headers) {
    source.forEach((value, key) => {
      headers[key] = value
    })
  } else if (Array.isArray(source)) {
    for (const [key, value] of source) headers[key] = value
  } else if (source) {
    Object.assign(headers, source)
  }
  if (access) headers.Authorization = `Bearer ${access}`
  return headers
}

/**
 * Wrapper das chamadas Nest do app cliente: injeta o Bearer da memória; em
 * 401 tenta 1 refresh e repete a chamada original. 401 persistente limpa tudo
 * (`onUnauthorized`); falha transitória do refresh preserva a sessão e
 * devolve o 401 original para o chamador decidir (retry do guard).
 */
export async function fetchWithAuth(url: string, init: RequestInit = {}): Promise<Response> {
  const send = (access: string | null): Promise<Response> =>
    fetch(url, {
      ...init,
      headers: mergeHeaders(init.headers, access),
      // Padrão atual: nenhum cookie. Fluxos de auth que dependem do cookie
      // HttpOnly `pendingAuthIntent` pedem `credentials: 'include'` na init.
      credentials: init.credentials ?? 'omit',
    })

  const first = await send(memory?.access ?? null)
  if (first.status !== 401) return first

  const refreshed = await refreshSession()
  if (!refreshed.ok) {
    if (refreshed.reason === 'login-required') onUnauthorized()
    return first
  }
  const retry = await send(memory?.access ?? null)
  if (retry.status === 401) onUnauthorized()
  return retry
}

export interface SessionUser {
  id: string
  email: string
  role: string
}

export type MeResult =
  | { ok: true; me: SessionUser }
  | { ok: false; reason: 'login-required' | 'network-error' }

/** `GET /auth/me` via wrapper (com retry em 401) — dono do e-mail real. */
export async function getMe(): Promise<MeResult> {
  if (!memory && !storedRefreshToken()) return { ok: false, reason: 'login-required' }

  try {
    const response = await fetchWithAuth(AUTH_ROUTES.me, { method: 'GET' })
    if (response.status === 401) return { ok: false, reason: 'login-required' }
    if (!response.ok) return { ok: false, reason: 'network-error' }
    const parsed = meEnvelope.safeParse(await response.json())
    if (!parsed.success) return { ok: false, reason: 'network-error' }
    return { ok: true, me: parsed.data.data }
  } catch {
    return { ok: false, reason: 'network-error' }
  }
}

/**
 * `POST /auth/logout` best-effort (idempotente no servidor) + limpeza local.
 * Nunca lança: mesmo sem rede a sessão local é encerrada.
 */
export async function logout(): Promise<void> {
  const access = memory?.access ?? null
  const refresh = storedRefreshToken() ?? memory?.refresh ?? null
  try {
    if (access && refresh) {
      const body = logoutRequest.safeParse({ refreshToken: refresh })
      if (body.success) {
        await fetch(AUTH_ROUTES.logout, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${access}`,
          },
          credentials: 'omit',
          body: JSON.stringify(body.data),
        })
      }
    }
  } catch {
    // best-effort: revogação remota falhou, limpeza local prossegue.
  } finally {
    clearSession()
  }
}

export type InitSessionResult =
  | { status: 'authenticated' }
  | { status: 'login-required' }
  | { status: 'network-error' }

/**
 * Boot (F5): com sessão em memória nada faz; com refresh salvo tenta o
 * refresh silencioso; sem refresh exige login. Nunca lança.
 */
export async function initSession(): Promise<InitSessionResult> {
  if (memory) return { status: 'authenticated' }
  if (!storedRefreshToken()) return { status: 'login-required' }
  try {
    const refreshed = await refreshSession()
    if (refreshed.ok) return { status: 'authenticated' }
    return { status: refreshed.reason }
  } catch {
    return { status: 'network-error' }
  }
}
/**
 * `GET /auth/check` com o access em memória. 401 limpa tudo; 403 significa
 * AuthGuard aprovado e RolesGuard negado nesta rota — sem refresh e sem logout.
 */
export async function refreshCheck(): Promise<CheckResult> {
  const session = memory
  if (!session) return { ok: false, reason: 'login-required' }

  try {
    const response = await fetch(AUTH_ROUTES.check, {
      method: 'GET',
      headers: { Authorization: `Bearer ${session.access}` },
      credentials: 'omit',
    })

    if (response.status === 401) {
      onUnauthorized()
      return { ok: false, reason: 'login-required' }
    }
    if (response.status === 403) {
      onForbidden()
      if (!tokenMatchesApp(session.access, CLIENTE_APP_IDENTITY)) {
        onUnauthorized()
        return { ok: false, reason: 'login-required' }
      }
      const role = decodeClaims(session.access)?.role
      return { ok: true, role: typeof role === 'string' ? role : '' }
    }
    if (!response.ok) return { ok: false, reason: 'network-error' }

    const parsed = checkResponse.safeParse(await response.json())
    if (!parsed.success || !tokenMatchesApp(session.access, CLIENTE_APP_IDENTITY)) {
      onUnauthorized()
      return { ok: false, reason: 'login-required' }
    }
    return { ok: true, role: parsed.data.role }
  } catch {
    return { ok: false, reason: 'network-error' }
  }
}

function decodePart(part: string): unknown {
  try {
    const padded = part.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (part.length % 4)) % 4)
    return JSON.parse(atob(padded)) as unknown
  } catch {
    return null
  }
}

export function decodeClaims(token: string): Record<string, unknown> | null {
  const parts = token.split('.')
  if (parts.length !== 3 || !parts[1]) return null
  const claims = decodePart(parts[1]!)
  return claims && typeof claims === 'object' ? (claims as Record<string, unknown>) : null
}

function tokenAlgorithm(token: string): unknown {
  const parts = token.split('.')
  if (parts.length !== 3 || !parts[0]) return null
  const header = decodePart(parts[0]!)
  return header && typeof header === 'object' ? (header as Record<string, unknown>).alg : null
}

// Compara iss/aud/context com a identidade do app da tela. A verificação
// criptográfica permanece no app Nest que emitiu o token.
export function tokenMatchesApp(token: string, expected: AppIdentity): boolean {
  if (tokenAlgorithm(token) !== JWT_ALGORITHM) return false
  const claims = decodeClaims(token)
  if (!claims) return false
  return (
    claims.iss === expected.issuer &&
    claims.aud === expected.audience &&
    claims.context === expected.context
  )
}
