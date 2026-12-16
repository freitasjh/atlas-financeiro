/**
 * Data client do control plane.
 *
 * Três fronteiras convivem:
 * - **Auth/sessão/MFA do operador** → control-plane Nest via `internal-http`
 *   (contrato v1). Nenhuma chamada de auth do provedor legado neste caminho.
 * - **13 leituras admin** → control-plane Nest via `internal-reads.http`
 *   (GET `/admin/reads/*`, envelope v1; ADR-001 reads-borda RF-10). A fachada
 *   `readInternalRpc`/`INTERNAL_READ_RPCS` permanece estável para as páginas.
 * - **Escritas admin + convites** → control-plane Nest via
 *   `internal-writes.http` (rotas `/admin/writes/*`, envelope v1; ADR-001
 *   writes-borda RF-11 e invite-borda RF-12). A fachada `writeInternalRpc`
 *   permanece estável; a allowlist legada de escrita está vazia e a
 *   substituta nomeada é o mapa HTTP `INTERNAL_WRITE_HTTP_ROUTES` (guardada
 *   por `internal-writes-http.spec.ts`/`internal-invite-http.spec.ts`). O
 *   botão de cancelar convite usa `admin_delete_invited_user` (DELETE
 *   cancel+delete); `admin_cancel_invite` (só-trilha) segue legado declarado.
 * - **Recuperação MFA** → `mfa-recovery-codes.service.ts` via HTTP v1
 *   `auth/mfa/recovery-codes/*` (ADR-001 edge-auth-borda RF-11); a substituta
 *   nomeada do consume legado é `consumeRecoveryCode` no mesmo arquivo,
 *   reexportada abaixo.
 *
 * A fachada exportada é estável: páginas e store continuam consumindo os
 * mesmos nomes.
 */

import {
  gateStateFromLabel,
  VERIFY_CLIENT_TIMEOUT_MS,
  type GateFailure,
  type OperatorGateDecision,
} from "@/internal/guard/operator-gate"
import { useInternalOperator } from "@/internal/guard/use-internal-operator"
import {
  authFlowAckEnvelope,
  operatorMfaChallengeEnvelope,
  operatorMfaEnrollEnvelope,
  operatorMfaFactorsEnvelope,
  operatorMfaVerifyEnvelope,
  operatorMfaVerifyRequest,
  operatorSessionEnvelope,
} from "@/contract/v1"
import {
  clearInternalTokens,
  currentInternalTokens,
  internalFetch,
  internalJson,
  INTERNAL_AUTH_ROUTES,
  loginInternalOperator,
  refreshInternalTokens,
  subscribeInternalAuthState,
} from "./internal-http"
import { consumeRecoveryCode } from "./mfa-recovery-codes.service"
import {
  readAalFromAccessToken,
  readSessionIdFromAccessToken,
  readSubFromAccessToken,
} from "./internal-token"
import { InternalAdminReadError, readInternalHttp } from "./internal-reads.http"
import {
  deleteInvitedUserInternalHttp,
  INTERNAL_WRITE_HTTP_ROUTES,
  InternalAdminWriteError,
  inviteUserInternalHttp,
  writeInternalHttp,
} from "./internal-writes.http"

export { InternalAdminReadError, InternalAdminWriteError }
export { deleteInvitedUserInternalHttp, inviteUserInternalHttp }

export { normalizeRecoveryCode } from "./mfa-recovery-codes"
export { consumeRecoveryCode, readSessionIdFromAccessToken }
export { readAalFromAccessToken }

export const INTERNAL_READ_RPCS = [
  "admin_list_tenants",
  "admin_count_tenants",
  "admin_get_tenant",
  "admin_list_members",
  "list_admin_audit_page",
  "admin_get_tenant_billing",
  "get_tenant_usage",
  "admin_list_tenant_switches",
  "admin_usage_series",
  "admin_mrr_summary",
  "admin_list_pending_invites",
  "admin_tenant_onboarding_state",
  "admin_invite_quota",
] as const

/**
 * Allowlist legada de RPC de escrita: **vazia** após o cutover das 4 escritas
 * para HTTP v1 (RF-11). A substituta nomeada é `INTERNAL_WRITE_HTTP_ROUTES`
 * (mapa nome legado → rota em `internal-writes.http.ts`), guardada pela spec
 * `internal-writes-http.spec.ts` — nunca reabrir esta lista para o legado.
 */
export const INTERNAL_WRITE_RPCS = [] as const

export type InternalReadRpc = (typeof INTERNAL_READ_RPCS)[number]
export type InternalWriteRpc = keyof typeof INTERNAL_WRITE_HTTP_ROUTES

export class InternalRpcNotAllowedError extends Error {
  readonly code = "internal-rpc-not-allowed"

  constructor(readonly rpcName: string) {
    super(`internal-rpc-not-allowed: ${rpcName}`)
    this.name = "InternalRpcNotAllowedError"
  }
}

export class InternalGateDeniedError extends Error {
  readonly code = "internal-gate-denied"

  constructor(readonly state: string) {
    super(`internal-gate-denied: ${state}`)
    this.name = "InternalGateDeniedError"
  }
}

interface RpcErrorLike {
  message?: unknown
  details?: unknown
  hint?: unknown
  code?: unknown
}

/**
 * Traduz rótulos de gate do banco (`0051`/`0037`/`0042`) para estados do guard.
 * Erro de negócio (ex.: `tenant-sort-invalid`) devolve `null` e mantém o estado.
 */
export function mapInternalGateError(error: unknown): OperatorGateDecision | null {
  if (typeof error === "string") return gateStateFromLabel(error)
  if (typeof error !== "object" || error === null) return null
  const record = error as RpcErrorLike
  for (const key of ["message", "details", "hint", "code"] as const) {
    const value = record[key]
    if (typeof value === "string") {
      const mapped = gateStateFromLabel(value)
      if (mapped !== null) return mapped
    }
  }
  return null
}

function assertAllowed(name: string, allowlist: readonly string[]): void {
  if (!allowlist.includes(name)) throw new InternalRpcNotAllowedError(name)
}

/**
 * Leitura admin via HTTP v1 do control-plane (0 RPC legada neste caminho).
 * Os 401/403 nomeados do guard viram `InternalGateDeniedError` como antes;
 * demais erros nomeados (404/400/500) sobem tipados sem corpo cru — a tela
 * os mapeia para o estado de erro atual, sem eco de PII.
 */
export async function readInternalRpc<T = unknown>(
  name: InternalReadRpc,
  args: Record<string, unknown> = {},
): Promise<T> {
  assertAllowed(name, INTERNAL_READ_RPCS)
  try {
    return await readInternalHttp<T>(name, args)
  } catch (error) {
    if (error instanceof InternalAdminReadError) {
      if (error.code === "operator-mfa-required") throw new InternalGateDeniedError("mfa-required")
      if (error.code === "operator-not-admin") throw new InternalGateDeniedError("denied")
      if (error.code === "operator-unauthenticated") throw new InternalGateDeniedError("unauthenticated")
    }
    throw error
  }
}

/**
 * Escrita admin via HTTP v1 do control-plane (0 chamadas ao cliente legado
 * neste caminho). Mesma fachada de antes: as páginas leem `outcome`
 * (`rejected` continua sucesso em 200, sem fechar o modal), o booleano do
 * cancel (`false` segue invisível na tela, como hoje) e a string do repair.
 * Os 401/403 nomeados do guard viram `InternalGateDeniedError` como nas
 * leituras; demais erros nomeados sobem tipados sem corpo cru. 401 persistente
 * é tratado dentro do `internalFetch` (1 refresh, depois limpa a sessão) —
 * nunca há fallback silencioso para o legado.
 */
export async function writeInternalRpc<T = unknown>(
  name: InternalWriteRpc,
  args: Record<string, unknown> = {},
): Promise<T> {
  assertAllowed(name, Object.keys(INTERNAL_WRITE_HTTP_ROUTES))
  const allowed = await useInternalOperator.getState().requireOperator({ force: true })
  if (!allowed) {
    throw new InternalGateDeniedError(useInternalOperator.getState().state)
  }
  try {
    return await writeInternalHttp<T>(name, args)
  } catch (error) {
    if (error instanceof InternalAdminWriteError) {
      if (error.code === "operator-mfa-required") throw new InternalGateDeniedError("mfa-required")
      if (error.code === "operator-not-admin") throw new InternalGateDeniedError("denied")
      if (error.code === "operator-unauthenticated") throw new InternalGateDeniedError("unauthenticated")
    }
    throw error
  }
}

// ============ 2. Sessão e auth do operador (control-plane) ============
// Access e refresh só em memória (`internal-http`); nada persistido.

export interface InternalSessionSnapshot {
  userId: string | null
  aalKey: "aal1" | "aal2" | null
}

/**
 * Snapshot da sessão **em memória** para a chave de cache do gate
 * (`userId:aalKey`). Não faz rede: sem token, devolve nulos.
 */
export async function readInternalSession(): Promise<InternalSessionSnapshot> {
  const tokens = currentInternalTokens()
  if (tokens === null) return { userId: null, aalKey: null }
  return {
    userId: readSubFromAccessToken(tokens.access),
    aalKey: readAalFromAccessToken(tokens.access),
  }
}

export async function getInternalAccessToken(): Promise<string | null> {
  return currentInternalTokens()?.access ?? null
}

export async function signInInternalOperator(
  email: string,
  password: string,
): Promise<{ ok: boolean }> {
  const result = await loginInternalOperator(email, password)
  return { ok: result.ok }
}

export async function signOutInternalOperator(): Promise<void> {
  const tokens = currentInternalTokens()
  try {
    if (tokens !== null) {
      // Best-effort: revoga família+jti no servidor; 401 persistente já limpa.
      await internalFetch(INTERNAL_AUTH_ROUTES.logout, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ refreshToken: tokens.refresh }),
      })
    }
  } catch {
    // sem rede a sessão local é encerrada mesmo assim.
  } finally {
    clearInternalTokens()
  }
}

export { subscribeInternalAuthState }

export interface InternalMfaFactor {
  id: string
  status: string
  friendlyName: string | null
}

export async function listInternalMfaFactors(): Promise<InternalMfaFactor[]> {
  const result = await internalJson(operatorMfaFactorsEnvelope, INTERNAL_AUTH_ROUTES.mfaFactors, {
    method: "GET",
    headers: { Accept: "application/json" },
  })
  if (!result.ok) throw new Error("internal-mfa-list-failed")
  return result.data.data.map((factor) => ({
    id: factor.id,
    status: factor.status,
    friendlyName: factor.friendlyName,
  }))
}

/**
 * Nome determinístico do fator TOTP do operador. O backend decide o nome do
 * fator; a constante permanece para consumidores/testes da fachada.
 */
export const INTERNAL_TOTP_FRIENDLY_NAME = "Atlas Internal" as const

export class InternalMfaEnrollConflictError extends Error {
  readonly code = "internal-mfa-enroll-conflict"

  constructor() {
    super("internal-mfa-enroll-conflict")
    this.name = "InternalMfaEnrollConflictError"
  }
}

export async function unenrollInternalMfaFactor(factorId: string): Promise<void> {
  const result = await internalJson(authFlowAckEnvelope, INTERNAL_AUTH_ROUTES.mfaUnenroll, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ factorId }),
  })
  if (!result.ok) throw new Error("internal-mfa-unenroll-failed")
}

/**
 * Descarta apenas fatores TOTP `unverified`. Fator `verified` exige o segundo
 * fator e nunca deve ser removido por limpeza de bootstrap.
 */
export async function unenrollUnverifiedInternalTotpFactors(
  factors?: readonly InternalMfaFactor[],
): Promise<void> {
  const source = factors ?? (await listInternalMfaFactors())
  const pending = source.filter((factor) => factor.status === "unverified")
  // Best-effort: um DELETE recusado não impede tentar o enroll; conflito
  // residual é tratado com exatamente 1 retry em `enrollInternalTotp`.
  await Promise.all(
    pending.map(async (factor) => {
      try {
        await unenrollInternalMfaFactor(factor.id)
      } catch {
        // intencional: o enroll seguinte é a prova de que a limpeza bastou.
      }
    }),
  )
}

export interface InternalTotpEnrollment {
  factorId: string
  secret: string
  uri: string
}

async function requestInternalTotpEnrollment(): Promise<InternalTotpEnrollment> {
  const result = await internalJson(operatorMfaEnrollEnvelope, INTERNAL_AUTH_ROUTES.mfaEnroll, {
    method: "POST",
    headers: { Accept: "application/json" },
  })
  if (!result.ok) {
    // 409 = já existe fator (verificado ou corrida com o list do bootstrap).
    if (result.status === 409) throw new InternalMfaEnrollConflictError()
    throw new Error("internal-mfa-enroll-failed")
  }
  return result.data.data
}

async function runInternalTotpEnrollment(): Promise<InternalTotpEnrollment> {
  // Enroll é idempotente no backend (reusa unverified). Um 409 residual é
  // tratado com no máximo 2 tentativas: limpar pendências e repetir 1x.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (attempt === 1) {
      await unenrollUnverifiedInternalTotpFactors()
    }
    try {
      return await requestInternalTotpEnrollment()
    } catch (error) {
      if (!(error instanceof InternalMfaEnrollConflictError)) throw error
    }
  }
  throw new InternalMfaEnrollConflictError()
}

let pendingInternalTotpEnrollment: Promise<InternalTotpEnrollment> | null = null

/**
 * Singleflight: StrictMode (e qualquer chamador concorrente) compartilha o
 * mesmo POST. Promessa é liberada no settle, antes do `.catch` do chamador,
 * de modo que o retry explícito sempre cria uma nova tentativa.
 */
export function enrollInternalTotp(): Promise<InternalTotpEnrollment> {
  if (pendingInternalTotpEnrollment !== null) return pendingInternalTotpEnrollment
  const run = runInternalTotpEnrollment()
  pendingInternalTotpEnrollment = run
  const release = () => {
    if (pendingInternalTotpEnrollment === run) pendingInternalTotpEnrollment = null
  }
  run.then(release, release)
  return run
}

export async function challengeInternalMfa(factorId: string): Promise<string> {
  const result = await internalJson(
    operatorMfaChallengeEnvelope,
    INTERNAL_AUTH_ROUTES.mfaChallenge,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ factorId }),
    },
  )
  if (!result.ok) throw new Error("internal-mfa-challenge-failed")
  return result.data.data.challengeId
}

export type InternalRefreshOutcome = "ok" | "pending" | "expired"

export interface InternalMfaVerifyResult {
  ok: boolean
  /** Estado do access pós-verify. Ausente em `ok:false`; `ok` por compat. */
  refresh?: InternalRefreshOutcome
}

/**
 * Renova o access após verify com **1 retry** em falha transitória. `pending`
 * = fator verificado mas access ainda aal1 (a tela não pode liberar o shell);
 * `expired` = refresh recusado, sessão limpa e login obrigatório.
 */
export async function refreshInternalAccess(): Promise<InternalRefreshOutcome> {
  const first = await refreshInternalTokens()
  if (first === "ok") return "ok"
  if (first === "login-required") return "expired"
  const retry = await refreshInternalTokens()
  if (retry === "ok") return "ok"
  return retry === "login-required" ? "expired" : "pending"
}

export async function verifyInternalMfa(input: {
  factorId: string
  challengeId: string
  code: string
}): Promise<InternalMfaVerifyResult> {
  const body = operatorMfaVerifyRequest.safeParse(input)
  if (!body.success) return { ok: false }
  const result = await internalJson(operatorMfaVerifyEnvelope, INTERNAL_AUTH_ROUTES.mfaVerify, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body.data),
  })
  if (!result.ok) return { ok: false }
  // O access em memória ainda carrega aal1: o refresh reemite com o `mfa` do
  // estado em DB (Q-01). O outcome é devolvido para a tela decidir: `pending`
  // mantém a tela e força novo refresh; `expired` volta ao login.
  return { ok: true, refresh: await refreshInternalAccess() }
}

export interface OperatorWireResult {
  status: number | null
  body: unknown
  failure: GateFailure | null
}

function parseJson(text: string): unknown {
  if (text.length === 0) return null
  try {
    return JSON.parse(text) as unknown
  } catch {
    return null
  }
}

/**
 * `GET /auth/session` para o veredito do gate. Devolve o fio cru
 * (status/body/failure) — a decisão continua pura em `operator-gate.ts`.
 */
async function requestOperatorSession(): Promise<OperatorWireResult> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), VERIFY_CLIENT_TIMEOUT_MS)
  try {
    const response = await internalFetch(INTERNAL_AUTH_ROUTES.session, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    })
    const raw = parseJson(await response.text())
    const parsed = operatorSessionEnvelope.safeParse(raw)
    return {
      status: response.status,
      // O gate decide sobre a sessão, não sobre o envelope.
      body: parsed.success ? parsed.data.data : raw,
      failure: null,
    }
  } catch {
    return {
      status: null,
      body: null,
      failure: controller.signal.aborted ? "timeout" : "network",
    }
  } finally {
    clearTimeout(timer)
  }
}

/**
 * 403 pode ser MFA pendente com access aal1 (guard exige `mfa` para
 * `super_admin`): 1 refresh + 1 retry antes de deixar o gate negar. 403 de
 * papel ou sessão revogada continua 403 e vira `denied`.
 */
export async function verifyInternalOperator(): Promise<OperatorWireResult> {
  const first = await requestOperatorSession()
  if (first.status !== 403) return first
  const refreshed = await refreshInternalTokens()
  if (refreshed !== "ok") return first
  return requestOperatorSession()
}
