/**
 * Leitura pura de claims do access token do operador.
 *
 * Nada aqui valida assinatura ou decide autorização: a verificação fica no
 * control-plane (`AuthGuard`) e estes helpers só alimentam a chave de cache do
 * gate (`userId:aalKey`) e o `session_id` da recuperação.
 */

export type AalKey = "aal1" | "aal2"

function decodePayload(token: string): Record<string, unknown> | null {
  const payload = token.split(".")[1]
  if (payload === undefined || payload.length === 0) return null
  try {
    const normalized = payload.replace(/-/g, "+").replace(/_/g, "/")
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=")
    const decoded: unknown = JSON.parse(atob(padded))
    return typeof decoded === "object" && decoded !== null && !Array.isArray(decoded)
      ? (decoded as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

/**
 * Q-01: `mfa` é a autoridade do backend; `aal` é derivado na emissão
 * (`aal2` se mfa, senão `aal1`). O claim `aal` é lido quando presente, mas
 * nunca é o único critério: sem ele, o booleano `mfa` decide.
 */
export function readAalFromAccessToken(token: string): AalKey | null {
  const claims = decodePayload(token)
  if (claims === null) return null
  if (claims.aal === "aal2" || claims.aal === "aal1") return claims.aal
  if (claims.mfa === true) return "aal2"
  if (claims.mfa === false) return "aal1"
  return null
}

export function readSubFromAccessToken(token: string): string | null {
  const claims = decodePayload(token)
  const sub = claims?.sub
  return typeof sub === "string" && sub.length > 0 ? sub : null
}

export function readContextFromAccessToken(token: string): string | null {
  const claims = decodePayload(token)
  const context = claims?.context
  return typeof context === "string" && context.length > 0 ? context : null
}

/** `session_id` do JWT da recuperação — chave do grant one-shot. */
export function readSessionIdFromAccessToken(token: string): string | null {
  const claims = decodePayload(token)
  const sessionId = claims?.session_id
  return typeof sessionId === "string" && sessionId.length > 0 ? sessionId : null
}
