// Boot de auth: roda ANTES de `createHashRouter`. Lê o link uma única vez,
// reescreve a URL imediatamente (token fora da barra) e só então valida o
// token opaco na borda Nest. Nenhuma sessão é criada aqui: access em memória
// é responsabilidade da rota de login; o cookie HttpOnly `pendingAuthIntent`
// é escrito pelo backend no mesmo handler da introspecção.

import {
  authHashDestination,
  readAuthIntentFromLocation,
  sanitizeIntentReturnTo,
} from "@/lib/auth-hash-intent"
import { clearAuthIntentHint, clearAuthIntentProof, setAuthIntentProof, writeAuthIntentHint } from "@/lib/auth-intent-session"
import {
  AuthFlowRequestError,
  postRecoveryIntrospect,
} from "@/modules/auth/service/auth-flows.http"

function replaceHashRoute(route: string): void {
  if (typeof window === "undefined") return
  // Remove também a search do link (token opaco nunca fica na barra).
  const path = window.location.pathname.split("?")[0]
  window.history.replaceState(null, "", `${path}#${route}`)
}

function returnToFrom(hash: string, search: string): string | null {
  const fromSearch = new URLSearchParams((search ?? "").replace(/^\?/, "")).get("retorno")
  const hashRaw = (hash ?? "").replace(/^#/, "")
  const hashParams = new URLSearchParams(hashRaw.startsWith("/") ? (hashRaw.split("?")[1] ?? "") : hashRaw)
  return sanitizeIntentReturnTo(fromSearch ?? hashParams.get("retorno"))
}

/** Consome o link de auth e devolve o controle ao router (idempotente sem payload). */
export async function bootstrapAuthFromHash(
  hash: string,
  search: string = typeof window === "undefined" ? "" : window.location.search,
): Promise<void> {
  const intent = readAuthIntentFromLocation(hash, search)
  if (intent.kind === "none") return

  const retorno = intent.kind === "token" && intent.flow === "invite" ? returnToFrom(hash, search) : null
  const destination = authHashDestination(intent, retorno)
  if (destination) replaceHashRoute(destination)
  if (intent.kind === "error") return

  clearAuthIntentProof()
  clearAuthIntentHint()
  try {
    const data = await postRecoveryIntrospect(intent.token)
    // Cookie de UX sem material de credencial: o guard só consulta o estado
    // no servidor quando há intenção em andamento (0 410 em página limpa).
    setAuthIntentProof({ token: intent.token, intentId: data.intentId, origem: data.origem })
    writeAuthIntentHint(data.origem)
  } catch (error) {
    const reason = error instanceof AuthFlowRequestError ? error.reason : "invalid"
    const mapped = reason === "expired" ? "expirado" : reason === "consumed" ? "consumido" : "invalido"
    clearAuthIntentProof()
    clearAuthIntentHint()
    replaceHashRoute(`/link-expirado?motivo=${mapped}`)
  }
}
