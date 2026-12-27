import { useEffect, useState, type ReactNode } from "react"
import { Navigate, useLocation } from "react-router-dom"
import { useTranslation } from "react-i18next"

import { Button } from "@/components/shadcn/ui/button"
import { RouteSkeleton } from "@/routes/route-skeleton"
import { hasAuthIntentHint } from "@/lib/auth-intent-session"
import { getPasswordIntent } from "@/modules/auth/service/auth-flows.http"
import { useAuthStore } from "@/store/auth-store"

interface GuardUser {
  id: string
  role?: string | null
}

function useGuardEffect(): void {
  const initialized = useAuthStore((s) => s.initialized)
  const init = useAuthStore((s) => s.init)
  useEffect(() => {
    if (!initialized) void init()
  }, [initialized, init])
}

/**
 * Papel efetivo do usuário: sempre o `role` do store, preenchido por
 * `/auth/me` no boot (fonte única da sessão Nest). Nenhuma consulta
 * assíncrona de papel: a decisão é síncrona no render, então não existe
 * janela de "papel pendente" nem reaproveitamento de papel de conta anterior.
 */
function useGuardRole(user: GuardUser | null): string | null {
  return user?.role ?? null
}

/**
 * Guard de onboarding: a autoridade é o estado da intenção no servidor
 * (`GET /auth/password/intent`), lido via cookie HttpOnly `pendingAuthIntent`.
 * Nenhum token ou access é lido daqui; falha de rede não bloqueia a navegação.
 */
function usePendingAuthIntent(user: GuardUser | null): "convite" | "recuperacao" | null {
  const [origem, setOrigem] = useState<"convite" | "recuperacao" | null>(null)

  useEffect(() => {
    if (!user) {
      setOrigem(null)
      return
    }
    if (!hasAuthIntentHint()) {
      setOrigem(null)
      return
    }
    let cancelled = false
    void getPasswordIntent().then((intent) => {
      if (!cancelled) setOrigem(intent?.estado === "ativo" ? intent.origem : null)
    })
    return () => {
      cancelled = true
    }
  }, [user?.id])

  return origem
}

function GuardErrorState() {
  const { t } = useTranslation()
  const error = useAuthStore((s) => s.error)
  const retryInit = useAuthStore((s) => s.retryInit)
  return (
    <div
      role="alert"
      className="flex min-h-svh w-full flex-col items-center justify-center gap-4 p-6 text-center"
    >
      <h2 className="text-lg font-semibold text-foreground">
        {t("shell.guardErrorTitle")}
      </h2>
      <p className="max-w-md text-sm text-muted-foreground">
        {error ?? t("shell.guardErrorFallback")} {t("shell.guardErrorHint")}
      </p>
      <Button type="button" onClick={() => retryInit()}>
        {t("common.retry")}
      </Button>
    </div>
  )
}

export function RequireSession({ children }: { children: ReactNode }) {
  const status = useAuthStore((s) => s.status)
  const user = useAuthStore((s) => s.user)
  const initialized = useAuthStore((s) => s.initialized)
  const location = useLocation()
  useGuardEffect()
  const role = useGuardRole(user)
  const pendingAuthIntent = usePendingAuthIntent(user)

  if (!initialized || status === "idle" || status === "loading") {
    return <RouteSkeleton />
  }

  if (status === "error") {
    return <GuardErrorState />
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />
  }

  // Intenção ativa no servidor: o onboarding manda na navegação.
  if (pendingAuthIntent) {
    return <Navigate to={`/definir-senha?origem=${pendingAuthIntent}`} replace />
  }

  // Super_admin nunca renderiza o tenant: vai para o control plane. O guard de
  // `/internal` decide first-access/MFA (gate do operador). Papel ausente fica
  // no tenant e nunca abre `/internal`.
  if (role === "super_admin") {
    return <Navigate to="/internal" replace />
  }

  return <>{children}</>
}
