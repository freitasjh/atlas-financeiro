/**
 * Cliente HTTP do operador interno (control-plane Nest, contrato v1).
 *
 * D-04: access e refresh vivem **só em memória** do módulo. Nada de
 * `localStorage`, `sessionStorage` ou cookie de access: F5 exige novo login.
 * Único ponto de Bearer da árvore interna; em 401 tenta **1** refresh
 * single-flight e repete a chamada original.
 */

import {
  authFlowErrorEnvelope,
  loginResponse,
  refreshRequest,
  refreshResponse,
  type LoginResponse,
} from "@/contract/v1"
import { readContextFromAccessToken } from "./internal-token"

const API_BASE =
  (import.meta.env.VITE_CONTROL_PLANE_URL as string | undefined)?.replace(/\/$/, "") ??
  (import.meta.env.DEV ? "http://localhost:3002" : "")

export const INTERNAL_API_BASE = API_BASE

/** Rotas do operador no control-plane (contrato v1 aditivo). */
export const INTERNAL_AUTH_ROUTES = {
  login: `${API_BASE}/auth/login`,
  refresh: `${API_BASE}/auth/refresh`,
  logout: `${API_BASE}/auth/logout`,
  session: `${API_BASE}/auth/session`,
  check: `${API_BASE}/auth/check`,
  mfaFactors: `${API_BASE}/auth/mfa/factors`,
  mfaEnroll: `${API_BASE}/auth/mfa/enroll`,
  mfaChallenge: `${API_BASE}/auth/mfa/challenge`,
  mfaVerify: `${API_BASE}/auth/mfa/verify`,
  mfaUnenroll: `${API_BASE}/auth/mfa/unenroll`,
  mfaRecoveryGenerate: `${API_BASE}/auth/mfa/recovery-codes/generate`,
  mfaRecoveryStatus: `${API_BASE}/auth/mfa/recovery-codes/status`,
  mfaRecoveryRegenerate: `${API_BASE}/auth/mfa/recovery-codes/regenerate`,
  mfaRecoveryConsume: `${API_BASE}/auth/mfa/recovery-codes/consume`,
} as const

export interface InternalTokens {
  access: string
  refresh: string
}

let memory: InternalTokens | null = null
let inflightRefresh: Promise<InternalRefreshOutcome> | null = null
const listeners = new Set<() => void>()

function notifyAuthChange(): void {
  for (const listener of [...listeners]) listener()
}

/** Assina troca de sessão local (login/logout/limpeza). */
export function subscribeInternalAuthState(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function currentInternalTokens(): Readonly<InternalTokens> | null {
  return memory
}

export function setInternalTokens(tokens: InternalTokens): void {
  memory = { access: tokens.access, refresh: tokens.refresh }
  notifyAuthChange()
}

export function clearInternalTokens(): void {
  if (memory === null) return
  memory = null
  inflightRefresh = null
  notifyAuthChange()
}

/** O access token precisa ser do control-plane; token de outro app é recusado. */
function isControlPlaneAccessToken(token: string): boolean {
  return readContextFromAccessToken(token) === "control-plane"
}

export type InternalRefreshOutcome = "ok" | "login-required" | "network-error"

/**
 * `POST /auth/refresh` com o refresh em memória. 400/401 limpa a sessão;
 * 429/5xx preserva (transitório). Single-flight: concorrentes compartilham a
 * mesma Promise e a família não é rotacionada duas vezes.
 */
export function refreshInternalTokens(): Promise<InternalRefreshOutcome> {
  if (inflightRefresh !== null) return inflightRefresh

  const run = (async (): Promise<InternalRefreshOutcome> => {
    const current = memory
    if (current === null) return "login-required"
    const body = refreshRequest.safeParse({ refreshToken: current.refresh })
    if (!body.success) {
      clearInternalTokens()
      return "login-required"
    }

    try {
      const response = await fetch(INTERNAL_AUTH_ROUTES.refresh, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        credentials: "omit",
        body: JSON.stringify(body.data),
      })
      if (response.status === 429 || response.status >= 500) return "network-error"
      if (!response.ok) {
        clearInternalTokens()
        return "login-required"
      }
      const parsed = refreshResponse.safeParse(await response.json())
      if (!parsed.success || !isControlPlaneAccessToken(parsed.data.data.accessToken)) {
        clearInternalTokens()
        return "login-required"
      }
      memory = {
        access: parsed.data.data.accessToken,
        refresh: parsed.data.data.refreshToken,
      }
      // Sem evento: rotação de token não muda a sessão lógica nem o veredito.
      // Login/logout/limpeza são os eventos que o guard precisa revalidar.
      return "ok"
    } catch {
      return "network-error"
    }
  })()

  inflightRefresh = run
  void run.finally(() => {
    if (inflightRefresh === run) inflightRefresh = null
  })
  return run
}

function mergeHeaders(
  source: RequestInit["headers"],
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
  if (access !== null) headers.Authorization = `Bearer ${access}`
  return headers
}

/**
 * Fetch com Bearer da memória e **1** refresh em 401. 401 persistente limpa a
 * sessão; falha transitória do refresh preserva a sessão e devolve o 401
 * original para o chamador decidir.
 */
export async function internalFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const send = (access: string | null): Promise<Response> =>
    fetch(path, {
      ...init,
      headers: mergeHeaders(init.headers, access),
      credentials: "omit",
    })

  const first = await send(memory?.access ?? null)
  if (first.status !== 401 || memory === null) return first

  const refreshed = await refreshInternalTokens()
  if (refreshed !== "ok") return first

  const retry = await send(memory?.access ?? null)
  if (retry.status === 401) clearInternalTokens()
  return retry
}

export type InternalJsonResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; error: string; field?: string; retryAfterSeconds?: number }

interface SafeParser<T> {
  safeParse(input: unknown): { success: true; data: T } | { success: false }
}

async function readError(response: Response): Promise<{ error: string; field?: string }> {
  try {
    const parsed = authFlowErrorEnvelope.safeParse(await response.json())
    if (parsed.success) {
      return parsed.data.field === undefined
        ? { error: parsed.data.error }
        : { error: parsed.data.error, field: parsed.data.field }
    }
  } catch {
    // corpo não-JSON: rótulo genérico, sem eco do conteúdo.
  }
  return { error: "operator-request-failed" }
}

/**
 * Chamada JSON tipada pelo envelope v1. Erro do servidor vira rótulo fixo do
 * envelope (`authFlowErrorEnvelope`), nunca detalhe de banco ou PII.
 */
export async function internalJson<T>(
  schema: SafeParser<T>,
  path: string,
  init: RequestInit = {},
): Promise<InternalJsonResult<T>> {
  try {
    const response = await internalFetch(path, init)
    if (!response.ok) {
      // Retry-After (429 de throttle/cota) é propagado como número; o corpo
      // do erro continua só rótulo nomeado, nunca ecoado ao chamador.
      const retryAfter = response.headers.get("Retry-After")
      const retryAfterSeconds =
        retryAfter !== null && /^\d+$/.test(retryAfter) ? Number(retryAfter) : undefined
      return {
        ok: false,
        status: response.status,
        ...(await readError(response)),
        ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
      }
    }
    const parsed = schema.safeParse(await response.json())
    if (!parsed.success) {
      return { ok: false, status: response.status, error: "operator-invalid-response" }
    }
    return { ok: true, data: parsed.data }
  } catch {
    return { ok: false, status: 0, error: "operator-network-error" }
  }
}

export type InternalLoginResult = { ok: true } | { ok: false }

/** Login no contrato v1; tokens ficam só na memória do módulo. */
export async function loginInternalOperator(
  email: string,
  password: string,
): Promise<InternalLoginResult> {
  const result = await internalJson<LoginResponse>(
    loginResponse,
    INTERNAL_AUTH_ROUTES.login,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ email, password }),
    },
  )
  if (!result.ok || !isControlPlaneAccessToken(result.data.data.accessToken)) {
    return { ok: false }
  }
  setInternalTokens({
    access: result.data.data.accessToken,
    refresh: result.data.data.refreshToken,
  })
  return { ok: true }
}
