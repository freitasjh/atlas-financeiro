import { create } from "zustand"

import {
  getMe,
  initSession,
  logout,
} from "@/session/session"

export type AuthStatus = "idle" | "loading" | "authenticated" | "unauthenticated" | "error"

export interface AuthUser {
  id: string
  email: string | null
  /** Papel em `public.profiles` (ex.: `user` | `super_admin`). Opcional: preenchido quando disponível. */
  role?: string | null
}

/** Piso de tempo máximo do boot de sessão: pendurar nunca deixa a tela branca. */
export const SESSION_INIT_TIMEOUT_MS = 10_000

/** Mensagem amigável para timeout técnico do boot de sessão (nunca vaza pro UI cru). */
export const SESSION_TIMEOUT_MESSAGE = "A verificação da sessão demorou mais que o esperado."

const SESSION_INIT_TIMEOUT_RAW = "session-init-timeout"

interface AuthState {
  status: AuthStatus
  user: AuthUser | null
  error: string | null
  initialized: boolean
  /** Sinal para a UI avisar que o reload não manteve a sessão. */
  reLoginRequired: boolean
  init: () => Promise<void>
  retryInit: () => Promise<void>
  syncFromMemory: () => Promise<void>
  signOut: () => Promise<void>
}

function friendlyAuthError(err: unknown): string {
  if (err instanceof Error && err.message === SESSION_INIT_TIMEOUT_RAW) {
    return SESSION_TIMEOUT_MESSAGE
  }
  return "Falha ao carregar sessão"
}

type ResolvedSession =
  | { kind: "authenticated"; user: AuthUser }
  | { kind: "login-required" }
  | { kind: "network-error" }

/**
 * Boot: `initSession()` restaura via refresh silencioso (F5) e `getMe()`
 * resolve o e-mail real. Falha transitória preserva a memória e vira `error`
 * com retry no guard — nunca autentica sem o e-mail real.
 */
async function resolveSessionUser(): Promise<ResolvedSession> {
  const boot = await initSession()
  if (boot.status === "login-required") return { kind: "login-required" }
  if (boot.status === "network-error") return { kind: "network-error" }

  const me = await getMe()
  if (me.ok) return { kind: "authenticated", user: { id: me.me.id, email: me.me.email, role: me.me.role } }
  return me.reason === "login-required" ? { kind: "login-required" } : { kind: "network-error" }
}

/** Checagem com teto de tempo: pendurar nunca deixa a tela branca. */
async function resolveSessionWithTimeout(): Promise<ResolvedSession> {
  let timerId: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      resolveSessionUser(),
      new Promise<never>((_, reject) => {
        timerId = setTimeout(
          () => reject(new Error(SESSION_INIT_TIMEOUT_RAW)),
          SESSION_INIT_TIMEOUT_MS,
        )
      }),
    ])
  } finally {
    if (timerId !== undefined) clearTimeout(timerId)
  }
}

export const useAuthStore = create<AuthState>((set, get) => ({
  status: "idle",
  user: null,
  error: null,
  initialized: false,
  reLoginRequired: false,

  async init() {
    if (get().initialized) return
    set({ status: "loading" })
    try {
      const result = await resolveSessionWithTimeout()
      if (result.kind === "authenticated") {
        set({
          status: "authenticated",
          user: result.user,
          error: null,
          reLoginRequired: false,
          initialized: true,
        })
      } else if (result.kind === "login-required") {
        set({ status: "unauthenticated", user: null, error: null, reLoginRequired: true, initialized: true })
      } else {
        // Falha transitória: memória é preservada; guard oferece retry.
        set({ status: "error", user: null, error: friendlyAuthError(new Error("network")), initialized: true })
      }
    } catch (err) {
      set({
        status: "error",
        user: null,
        error: friendlyAuthError(err),
        initialized: true,
      })
    }
  },

  async syncFromMemory() {
    // Após login no contrato v1, a sessão já está em memória. Busca o
    // e-mail real via /auth/me antes de autenticar o store.
    const me = await getMe()
    if (!me.ok) {
      set({ status: 'unauthenticated', user: null, error: null, reLoginRequired: true, initialized: true })
      return
    }
    set({ status: 'authenticated', user: { id: me.me.id, email: me.me.email, role: me.me.role }, error: null, reLoginRequired: false, initialized: true })
  },

  async retryInit() {
    set({ initialized: false, status: "idle", error: null, reLoginRequired: false })
    await get().init()
  },

  async signOut() {
    // Best-effort: revoga a família do refresh no backend; mesmo sem rede a
    // sessão local é encerrada.
    await logout()
    set({ status: "unauthenticated", user: null, error: null })
  },
}))
