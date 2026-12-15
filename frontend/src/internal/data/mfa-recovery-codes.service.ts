/**
 * Cliente HTTP v1 dos códigos de recuperação MFA (ADR-001 edge-auth-borda, RF-11).
 *
 * Única borda de recuperação do painel interno: generate/status/regenerate/
 * consume no control-plane sob `auth/mfa/recovery-codes/*`, via `internalJson`
 * (Bearer da sessão em memória, 1 refresh em 401 — `internal-http`). O fio v1
 * é camelCase (`setId`, `usedAt`, `attemptsRemaining`); as telas continuam
 * recebendo as formas legadas (`set_id`, `used_at`, `attempts_remaining`),
 * traduzidas aqui. Plaintext só existe no 200 de generate/regenerate e nunca
 * é persistido nem logado; erros são só o rótulo nomeado do envelope, sem
 * corpo cru nem PII.
 *
 * Substituta nomeada do caminho legado (Edge + RPC de consume): `consume`
 * sucesso promove a sessão pela família no backend e o cliente rotaciona via
 * refresh interno, confirmando `aal2` no access em memória — sem descartar a
 * sessão e sem re-login (guarda: `mfa-recovery-client.spec.ts`).
 */

import {
  operatorRecoveryCodeConsumeEnvelope,
  operatorRecoveryCodeListEnvelope,
  operatorRecoveryCodeStatusEnvelope,
  operatorRecoveryCodesRegenerateEnvelope,
} from "@/contract/v1"
import {
  INTERNAL_AUTH_ROUTES,
  internalJson,
  currentInternalTokens,
  refreshInternalTokens,
} from "./internal-http"
import { readAalFromAccessToken } from "./internal-token"
import {
  normalizeRecoveryCode,
  type RecoveryCodesList,
  type RecoveryConsumeOutcome,
  type RecoveryStatus,
} from "./mfa-recovery-codes"

export type RecoveryServiceResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; status: number | null }

export interface RecoveryCodesService {
  generate: () => Promise<RecoveryServiceResult<RecoveryCodesList>>
  status: () => Promise<RecoveryServiceResult<RecoveryStatus>>
  regenerate: (confirmation: string) => Promise<RecoveryServiceResult<RecoveryCodesList>>
}

const JSON_HEADERS = { "Content-Type": "application/json", Accept: "application/json" } as const

type ListData = { setId: string; codes: string[] }

function toList(data: ListData): RecoveryCodesList {
  return { set_id: data.setId, codes: [...data.codes] }
}

function toStatus(data: {
  total: number
  remaining: number
  low: boolean
  codes: ReadonlyArray<{ id: string; usedAt: string | null }>
}): RecoveryStatus {
  return {
    total: data.total,
    remaining: data.remaining,
    low: data.low,
    codes: data.codes.map((code) => ({ id: code.id, used_at: code.usedAt })),
  }
}

export const recoveryCodesService: RecoveryCodesService = {
  generate: async () => {
    const result = await internalJson(operatorRecoveryCodeListEnvelope, INTERNAL_AUTH_ROUTES.mfaRecoveryGenerate, {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({}),
    })
    return result.ok
      ? { ok: true, data: toList(result.data.data) }
      : { ok: false, error: result.error, status: result.status }
  },

  status: async () => {
    const result = await internalJson(operatorRecoveryCodeStatusEnvelope, INTERNAL_AUTH_ROUTES.mfaRecoveryStatus, {
      method: "GET",
      headers: { Accept: "application/json" },
    })
    return result.ok
      ? { ok: true, data: toStatus(result.data.data) }
      : { ok: false, error: result.error, status: result.status }
  },

  regenerate: async (confirmation: string) => {
    const result = await internalJson(
      operatorRecoveryCodesRegenerateEnvelope,
      INTERNAL_AUTH_ROUTES.mfaRecoveryRegenerate,
      {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ confirmation }),
      },
    )
    return result.ok
      ? { ok: true, data: toList(result.data.data) }
      : { ok: false, error: result.error, status: result.status }
  },
}

/** Refresh para aal2 com 1 retry transitório (molde de `refreshInternalAccess`). */
async function rotateToAal2(): Promise<boolean> {
  let outcome = await refreshInternalTokens()
  if (outcome === "network-error") outcome = await refreshInternalTokens()
  if (outcome !== "ok") return false
  const access = currentInternalTokens()?.access ?? null
  return access !== null && readAalFromAccessToken(access) === "aal2"
}

/**
 * Consome um código na rota Nest aal1. Falhas esperadas de negócio voltam no
 * outcome 200 discriminado do backend; negações de guard (401/403 nomeados,
 * incl. inactive) voltam como `ok:false` com o rótulo, sem escrita nem queda
 * para outro caminho. Sucesso exige access `aal2` pós-rotate em memória.
 */
export async function consumeRecoveryCode(code: string): Promise<RecoveryConsumeOutcome> {
  const normalized = normalizeRecoveryCode(code)
  if (normalized.length === 0) return { ok: false, error: "mfa-recovery-code-invalid" }

  const result = await internalJson(
    operatorRecoveryCodeConsumeEnvelope,
    INTERNAL_AUTH_ROUTES.mfaRecoveryConsume,
    {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({ code: normalized }),
    },
  )
  if (!result.ok) return { ok: false, error: result.error }

  const data = result.data.data
  if (!data.ok) {
    const outcome: Extract<RecoveryConsumeOutcome, { ok: false }> = { ok: false, error: data.error }
    if (data.attemptsRemaining !== undefined) outcome.attempts_remaining = data.attemptsRemaining
    if (data.retryAfterSeconds !== undefined) outcome.retry_after_seconds = data.retryAfterSeconds
    return outcome
  }

  return (await rotateToAal2())
    ? { ok: true, remaining: data.remaining }
    : { ok: false, error: "mfa-recovery-aal-promotion-failed" }
}
