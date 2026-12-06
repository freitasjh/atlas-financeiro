// Ponte síncrona do fragmento de auth (convite/recuperação).
//
// Módulo puro: classifica o link ANTES do router e devolve só um `token`
// opaco — nunca `access_token`/`refresh_token`. Quem valida é a borda Nest
// (`POST /auth/recovery/introspect`); o access não é persistido em lugar
// algum. `replaceState` acontece no boot antes de qualquer navegação.

export type AuthFlowKind = "invite" | "recovery" | "signup" | "magiclink"

export type AuthHashIntent =
  | { kind: "token"; flow: AuthFlowKind; token: string }
  | { kind: "error"; reason: "expirado" | "invalido" | "consumido"; errorCode: string | null }
  | { kind: "none" }

const KNOWN_FLOWS: readonly AuthFlowKind[] = ["invite", "recovery", "signup", "magiclink"]

function asFlow(value: string | null): AuthFlowKind {
  const normalized = (value ?? "").toLowerCase()
  if (normalized === "recuperacao") return "recovery"
  return (KNOWN_FLOWS as readonly string[]).includes(normalized)
    ? (normalized as AuthFlowKind)
    : "invite"
}

function fromParams(params: URLSearchParams): AuthHashIntent {
  const error = params.get("error")
  const errorCode = params.get("error_code")
  if (error || errorCode) {
    const code = (errorCode ?? error ?? "").toLowerCase()
    const reason = code === "otp_expired" || code === "intent-expired" ? "expirado" : code === "intent-used" ? "consumido" : "invalido"
    return { kind: "error", reason, errorCode: errorCode ?? error ?? null }
  }

  const token = params.get("token")
  if (token) return { kind: "token", flow: asFlow(params.get("type") ?? params.get("origem")), token }

  // Tokens de sessão antigos não viram sessão no cliente: falha fechado.
  if (params.has("access_token") || params.has("refresh_token")) {
    return { kind: "error", reason: "invalido", errorCode: null }
  }
  return { kind: "none" }
}

/** Classifica um fragmento (`window.location.hash` ou equivalente). */
export function readAuthHashIntent(hash: string): AuthHashIntent {
  const raw = (hash ?? "").replace(/^#/, "")
  if (!raw || raw.startsWith("/") || raw.startsWith("?")) return { kind: "none" }
  return fromParams(new URLSearchParams(raw))
}

/**
 * Classifica o link inteiro: fragmento legado ou `?token=` na search do link
 * relativo emitido pela borda (`/definir-senha?origem=recuperacao&token=...`).
 */
export function readAuthIntentFromLocation(hash: string, search: string): AuthHashIntent {
  const fromHash = readAuthHashIntent(hash)
  if (fromHash.kind !== "none") return fromHash
  return fromParams(new URLSearchParams((search ?? "").replace(/^\?/, "")))
}

/** Rota canônica (hash router, sem `#`) reescrita antes de qualquer navegação. */
export function authHashDestination(intent: AuthHashIntent, retorno?: string | null): string | null {
  if (intent.kind === "error") return `/link-expirado?motivo=${intent.reason}`
  if (intent.kind === "none") return null
  if (intent.flow === "invite") {
    return retorno ? `/definir-senha?origem=convite&retorno=${encodeURIComponent(retorno)}` : "/definir-senha?origem=convite"
  }
  if (intent.flow === "recovery") return "/definir-senha?origem=recuperacao"
  return "/"
}

/** `?retorno=` só vale para convite e nunca aceita URL absoluta ou `//host`. */
export function sanitizeIntentReturnTo(value: string | null): string | null {
  if (!value || !value.startsWith("/") || value.startsWith("//") || /[\s\\]/.test(value)) return null
  return value
}
