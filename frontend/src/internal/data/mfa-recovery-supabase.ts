/**
 * Fronteira da recuperação (RF-11 / D-04): o Supabase permanece nesta fatia.
 *
 * Este é o **único** arquivo de `src/internal/data/` que fala com
 * `@/lib/supabase`. Regras:
 * - a sessão aal1 do Supabase serve só para consumir o código e gerar/listar
 *   códigos na Edge; **nunca** é promovida a sessão do control-plane;
 * - `aal2` do Supabase não vira `operator` no gate;
 * - após consumir o código, a sessão do control-plane é descartada e o
 *   operador precisa entrar de novo (`re-login` obrigatório).
 *
 * Pergunta aberta (dona: frontend-engineer + engineer): como obter a sessão
 * Supabase aal1 para o consumo depois que o login migrou para o control-plane.
 * Nenhum mecanismo é inventado aqui: sem sessão, o erro é nomeado.
 */

import { supabase } from "@/lib/supabase"
import { clearInternalTokens } from "./internal-http"
import { normalizeRecoveryCode, type RecoveryConsumeOutcome } from "./mfa-recovery-codes"
import { readAalFromAccessToken, readSessionIdFromAccessToken } from "./internal-token"

export { normalizeRecoveryCode, readSessionIdFromAccessToken }

/** Token da sessão Supabase existente; `null` quando não há sessão. */
export async function getSupabaseAccessToken(): Promise<string | null> {
  const { data } = await supabase.auth.getSession()
  return data.session?.access_token ?? null
}

/**
 * Há sessão Supabase na memória? O caminho de dados legado (RPCs admin) e a
 * recuperação dependem dela; sem sessão, a chamada seria um 401 garantido.
 */
export async function hasSupabaseSession(): Promise<boolean> {
  return (await getSupabaseAccessToken()) !== null
}

interface ConsumeRpcRecord {
  ok?: unknown
  remaining?: unknown
  error?: unknown
  attempts_remaining?: unknown
  retry_after_seconds?: unknown
}

function consumeFailure(record: ConsumeRpcRecord): RecoveryConsumeOutcome {
  const label = typeof record.error === "string" && record.error.length > 0
    ? record.error
    : "mfa-recovery-code-invalid"
  const outcome: {
    ok: false
    error: string
    attempts_remaining?: number
    retry_after_seconds?: number
  } = { ok: false, error: label }
  if (typeof record.attempts_remaining === "number") {
    outcome.attempts_remaining = record.attempts_remaining
  }
  if (typeof record.retry_after_seconds === "number") {
    outcome.retry_after_seconds = record.retry_after_seconds
  }
  return outcome
}

/**
 * Consome um código na RPC do Supabase e confirma a elevação no token
 * renovado. O sucesso **descarta** a sessão do control-plane: o operador
 * reloga (RF-11), em vez de o aal2 do Supabase virar `operator`.
 */
export async function consumeRecoveryCode(code: string): Promise<RecoveryConsumeOutcome> {
  const { data: sessionData } = await supabase.auth.getSession()
  const token = sessionData.session?.access_token ?? null
  const sessionId = token === null ? null : readSessionIdFromAccessToken(token)
  if (sessionId === null) return { ok: false, error: "mfa-recovery-session-mismatch" }

  const { data, error } = await supabase.rpc("mfa_recovery_consume", {
    p_code: normalizeRecoveryCode(code),
    p_session_id: sessionId,
  })
  if (error !== null && error !== undefined) {
    const message = (error as { message?: unknown }).message
    return {
      ok: false,
      error: typeof message === "string" && message.length > 0
        ? message
        : "mfa-recovery-code-invalid",
    }
  }
  if (typeof data !== "object" || data === null) {
    return { ok: false, error: "mfa-recovery-code-invalid" }
  }
  const record = data as ConsumeRpcRecord
  if (record.ok !== true || typeof record.remaining !== "number") return consumeFailure(record)

  try {
    const { data: refreshed, error: refreshError } = await supabase.auth.refreshSession()
    if (refreshError !== null && refreshError !== undefined) {
      return { ok: false, error: "mfa-recovery-aal-promotion-failed" }
    }
    const accessToken = refreshed?.session?.access_token ?? null
    if (accessToken === null || readAalFromAccessToken(accessToken) !== "aal2") {
      return { ok: false, error: "mfa-recovery-aal-promotion-failed" }
    }
    // RF-11: re-login obrigatório; nenhuma sessão do control-plane é
    // promovida pelo aal2 do Supabase.
    clearInternalTokens()
    return { ok: true, remaining: record.remaining }
  } catch {
    return { ok: false, error: "mfa-recovery-aal-promotion-failed" }
  }
}
