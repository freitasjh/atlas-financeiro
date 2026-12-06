// auth-flows-nest RF-01/RF-05/RF-06/RF-07 — única borda HTTP dos três fluxos.
// Bearer/refresh ficam em `fetchWithAuth`; nenhum header é montado à mão e
// nenhum erro devolve corpo cru, e-mail, sub ou token ao chamador.
import {
  authFlowAckEnvelope,
  authFlowErrorEnvelope,
  passwordChangeRequest,
  passwordIntentEnvelope,
  passwordSetRequest,
  recoveryAcceptedEnvelope,
  recoveryIntrospectEnvelope,
  recoveryIntrospectRequest,
  recoveryRequest,
  signupRequest,
  type PasswordIntentEnvelope,
  type RecoveryIntrospectEnvelope,
} from '@/contract/v1'
import { fetchWithAuth } from '@/session/session'

const API_BASE =
  (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ??
  (import.meta.env.DEV ? 'http://localhost:3001' : '')
const AUTH_FLOWS_URL = `${API_BASE}/auth`

export interface SignupWirePayload {
  email: string
  password: string
  kind: 'pf' | 'pj'
  document: string
}

export interface SignupResult {
  status: number
  retryAfterSeconds: number | null
}

export type AuthFlowReason =
  | 'invalid'
  | 'expired'
  | 'consumed'
  | 'invalid-field'
  | 'password-invalid'
  | 'rate-limited'
  | 'login-required'
  | 'network'

/** Erro nomeado: `message` é sempre o código, nunca o envelope recebido. */
export class AuthFlowRequestError extends Error {
  constructor(
    readonly reason: AuthFlowReason,
    readonly field?: string,
  ) {
    super(reason)
    this.name = 'AuthFlowRequestError'
  }
}

interface ResponseLike {
  status: number
  ok: boolean
  headers?: { get(name: string): string | null }
  json(): Promise<unknown>
}

function retryAfter(headers: ResponseLike['headers']): number | null {
  const raw = headers?.get('Retry-After')
  if (raw === null || raw === undefined || !/^\d+$/.test(raw.trim())) return null
  const seconds = Number(raw.trim())
  return Number.isSafeInteger(seconds) ? Math.min(300, seconds) : null
}

async function send(path: string, init: RequestInit = {}): Promise<ResponseLike> {
  const headers: Record<string, string> = {}
  if (init.body !== undefined) headers['Content-Type'] = 'application/json'
  return (await fetchWithAuth(`${AUTH_FLOWS_URL}${path}`, {
    ...init,
    credentials: 'include',
    headers: { ...headers, ...(init.headers as Record<string, string> | undefined) },
  })) as ResponseLike
}

async function safeJson(response: ResponseLike): Promise<unknown> {
  try {
    return await response.json()
  } catch {
    return null
  }
}

function reasonFor(status: number, code: string | undefined, field: string | undefined): AuthFlowRequestError {
  if (status === 401 && code === 'password-invalid') return new AuthFlowRequestError('password-invalid', field)
  if (status === 401) return new AuthFlowRequestError('login-required', field)
  if (status === 400) return new AuthFlowRequestError('invalid-field', field)
  if (status === 429) return new AuthFlowRequestError('rate-limited', field)
  if (status === 410 && code === 'intent-expired') return new AuthFlowRequestError('expired', field)
  if (status === 410 && code === 'intent-used') return new AuthFlowRequestError('consumed', field)
  if (status === 410) return new AuthFlowRequestError('invalid', field)
  return new AuthFlowRequestError('network', field)
}

async function namedError(response: ResponseLike): Promise<AuthFlowRequestError> {
  const parsed = authFlowErrorEnvelope.safeParse(await safeJson(response))
  return reasonFor(response.status, parsed.success ? parsed.data.error : undefined, parsed.success ? parsed.data.field : undefined)
}

/** POST /auth/signup — invite-only; resposta 201 genérica para convite ausente/duplicata. */
export async function postSignup(payload: SignupWirePayload): Promise<SignupResult> {
  if (!signupRequest.safeParse(payload).success) return { status: 400, retryAfterSeconds: null }
  try {
    const response = await send('/signup', { method: 'POST', body: JSON.stringify(signupRequest.parse(payload)) })
    if (response.status === 201) return { status: 201, retryAfterSeconds: null }
    if (response.status === 429) return { status: 429, retryAfterSeconds: retryAfter(response.headers) }
    if (response.status === 400) return { status: 400, retryAfterSeconds: null }
    return { status: 0, retryAfterSeconds: null }
  } catch {
    return { status: 0, retryAfterSeconds: null }
  }
}

/** POST /auth/recovery/request — 202 uniforme, sem token e sem distinção de existência. */
export async function postRecoveryRequest(email: string): Promise<SignupResult> {
  if (!recoveryRequest.safeParse({ email }).success) return { status: 400, retryAfterSeconds: null }
  try {
    const response = await send('/recovery/request', {
      method: 'POST',
      body: JSON.stringify(recoveryRequest.parse({ email })),
    })
    if (recoveryAcceptedEnvelope.safeParse(await safeJson(response)).success) {
      return { status: 202, retryAfterSeconds: null }
    }
    if (response.status === 429) return { status: 429, retryAfterSeconds: retryAfter(response.headers) }
    return { status: response.status === 400 ? 400 : 0, retryAfterSeconds: null }
  } catch {
    return { status: 0, retryAfterSeconds: null }
  }
}

/** POST /auth/recovery/introspect — token opaco no body, nunca na URL. */
export async function postRecoveryIntrospect(
  token: string,
): Promise<RecoveryIntrospectEnvelope['data']> {
  if (!recoveryIntrospectRequest.safeParse({ token }).success) {
    throw new AuthFlowRequestError('invalid-field', 'token')
  }
  const response = await send('/recovery/introspect', {
    method: 'POST',
    body: JSON.stringify({ token }),
  })
  if (!response.ok) throw await namedError(response)
  const parsed = recoveryIntrospectEnvelope.safeParse(await safeJson(response))
  if (!parsed.success) throw new AuthFlowRequestError('network')
  return parsed.data.data
}

/** GET /auth/password/intent — Estado da intenção; ausente ⇒ null. */
export async function getPasswordIntent(): Promise<PasswordIntentEnvelope['data'] | null> {
  try {
    const response = await send('/password/intent', { method: 'GET', cache: 'no-store' })
    if (!response.ok) return null
    const parsed = passwordIntentEnvelope.safeParse(await safeJson(response))
    return parsed.success ? parsed.data.data : null
  } catch {
    return null
  }
}

/** POST /auth/password/set — consome token sem emitir sessão. */
export async function postPasswordSet(input: {
  intentId: string
  token: string
  password: string
}): Promise<void> {
  if (!passwordSetRequest.safeParse(input).success) {
    throw new AuthFlowRequestError('invalid-field', 'password')
  }
  const response = await send('/password/set', {
    method: 'POST',
    body: JSON.stringify(passwordSetRequest.parse(input)),
  })
  if (!response.ok) throw await namedError(response)
  if (!authFlowAckEnvelope.safeParse(await safeJson(response)).success) {
    throw new AuthFlowRequestError('network')
  }
}

/** POST /auth/password/change — re-verificação no backend, dono por Principal.sub. */
export async function postPasswordChange(input: {
  currentPassword: string
  password: string
}): Promise<void> {
  if (!passwordChangeRequest.safeParse(input).success) {
    throw new AuthFlowRequestError('invalid-field', 'password')
  }
  const response = await send('/password/change', {
    method: 'POST',
    body: JSON.stringify(passwordChangeRequest.parse(input)),
  })
  if (!response.ok) throw await namedError(response)
  if (!authFlowAckEnvelope.safeParse(await safeJson(response)).success) {
    throw new AuthFlowRequestError('network')
  }
}
