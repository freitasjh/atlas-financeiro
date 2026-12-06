// Substituta nomeada do antigo cookie de onboarding: `pendingAuthIntent`
// (`sub:origem:intentId`, TTL de 15 min, sem token cru). A borda Nest grava o
// cookie HttpOnly no mesmo handler em que valida o token de recuperação; aqui
// só há leitura/expiração para testes e ponte de UX — a autoridade é o estado
// no servidor, consultado por `GET /auth/password/intent`.

export const PENDING_AUTH_INTENT_COOKIE = "pendingAuthIntent"
export const PENDING_AUTH_INTENT_TTL_SECONDS = 15 * 60

export type PasswordIntentOrigin = "convite" | "recuperacao"

const ORIGIN_SEPARATOR = ":"

export interface PendingAuthIntentOptions {
  doc?: CookieDocumentLike | null
  secure?: boolean
}

interface CookieDocumentLike {
  cookie: string
}

interface ParsedPendingAuthIntent {
  sub: string
  origem: PasswordIntentOrigin
  intentId: string
}

function defaultDoc(): CookieDocumentLike | null {
  return typeof document === "undefined" ? null : (document as unknown as CookieDocumentLike)
}

function defaultSecure(): boolean {
  return typeof window !== "undefined" && window.location.protocol === "https:"
}

function parseCookieValue(value: string): ParsedPendingAuthIntent | null {
  const [sub, origemRaw, intentId, ...rest] = value.split(ORIGIN_SEPARATOR)
  if (!sub || !intentId || rest.length > 0) return null
  if (origemRaw !== "convite" && origemRaw !== "recuperacao") return null
  return { sub, origem: origemRaw, intentId }
}

function cookieValueFor(sub: string, origem: PasswordIntentOrigin, intentId: string): string {
  return encodeURIComponent(`${sub}${ORIGIN_SEPARATOR}${origem}${ORIGIN_SEPARATOR}${intentId}`)
}

/** String de cookie no formato emitido pela borda (HttpOnly vem do servidor). */
export function buildPendingAuthIntentCookie(
  sub: string,
  origem: PasswordIntentOrigin,
  intentId: string,
  secure: boolean,
): string {
  return `${PENDING_AUTH_INTENT_COOKIE}=${cookieValueFor(sub, origem, intentId)}; Path=/; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}; Max-Age=${PENDING_AUTH_INTENT_TTL_SECONDS}`
}

function buildExpiredCookie(secure: boolean): string {
  return `${PENDING_AUTH_INTENT_COOKIE}=; Path=/; SameSite=Lax${secure ? "; Secure" : ""}; Max-Age=0`
}

function readRawCookie(raw: string | null | undefined): string | null {
  if (!raw) return null
  const match = raw.match(new RegExp(`(?:^|;\\s*)${PENDING_AUTH_INTENT_COOKIE}=([^;]*)`))
  if (!match) return null
  try {
    const value = decodeURIComponent(match[1] ?? "")
    return value.length > 0 ? value : null
  } catch {
    return null
  }
}

export function readPendingAuthIntent(raw: string | null | undefined): ParsedPendingAuthIntent | null {
  const value = readRawCookie(raw)
  return value ? parseCookieValue(value) : null
}

export function hasPendingAuthIntentFor(raw: string | null | undefined, sub: string | null | undefined): boolean {
  if (!sub) return false
  return readPendingAuthIntent(raw)?.sub === sub
}

export function clearPendingAuthIntent(options: PendingAuthIntentOptions = {}): void {
  const doc = options.doc ?? defaultDoc()
  if (!doc) return
  doc.cookie = buildExpiredCookie(options.secure ?? defaultSecure())
}
