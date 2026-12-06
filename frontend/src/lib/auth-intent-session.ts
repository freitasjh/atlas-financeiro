// RF-05 — prova do link de recuperação. Só em memória: nunca cookie, storage
// ou URL persistida. O cookie `pendingAuthIntent` é HttpOnly e escrito pela
// borda Nest no mesmo handler que valida o token; aqui vive apenas o material
// necessário para `POST /auth/password/set`.

export interface AuthIntentProof {
  readonly intentId: string
  readonly origem: "convite" | "recuperacao"
  readonly token: string
}

/** Ponteiro de UX não sensível — nunca token, sub ou intentId. */
export const AUTH_INTENT_HINT_COOKIE = 'pendingAuthIntentHint'
const HINT_TTL_SECONDS = 15 * 60

let proof: AuthIntentProof | null = null

export function writeAuthIntentHint(origem: AuthIntentProof['origem']): void {
  if (typeof document === 'undefined') return
  document.cookie = `${AUTH_INTENT_HINT_COOKIE}=${origem}; Path=/; SameSite=Lax; Max-Age=${HINT_TTL_SECONDS}`
}

export function hasAuthIntentHint(): boolean {
  if (typeof document === 'undefined') return false
  return new RegExp(`(?:^|;\\s*)${AUTH_INTENT_HINT_COOKIE}=(?:convite|recuperacao)(?:;|$)`).test(document.cookie)
}

export function clearAuthIntentHint(): void {
  if (typeof document === 'undefined') return
  document.cookie = `${AUTH_INTENT_HINT_COOKIE}=; Path=/; SameSite=Lax; Max-Age=0`
}

export function setAuthIntentProof(next: AuthIntentProof): void {
  proof = next
}

export function getAuthIntentProof(): Readonly<AuthIntentProof> | null {
  return proof
}

export function clearAuthIntentProof(): void {
  proof = null
}
