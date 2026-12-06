import * as React from "react"
import { Eye, EyeOff, Loader2 } from "lucide-react"
import { Navigate, useNavigate, useSearchParams } from "react-router-dom"
import { useTranslation } from "react-i18next"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "zod"
import { toast } from "sonner"

import { clearAuthIntentHint, clearAuthIntentProof, getAuthIntentProof } from "@/lib/auth-intent-session"
import {
  AuthFlowRequestError,
  getPasswordIntent,
  postPasswordSet,
} from "@/modules/auth/service/auth-flows.http"
import { sanitizeReturnTo } from "@/internal/guard/resolve-onboarding"
import { RouteSkeleton } from "@/routes/route-skeleton"

import { AuthShell } from "@/components/shadcn/auth/auth-shell"
import { PasswordStrengthMeter } from "@/components/shadcn/auth/password-strength-meter"
import { Button } from "@/components/shadcn/ui/button"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/shadcn/ui/field"
import { Input } from "@/components/shadcn/ui/input"

type SessionCheck = "checking" | "present" | "absent"

/**
 * O veredito do guard do control plane vive em memória (sem `persist`). Import
 * dinâmico mantém a árvore `/internal` fora do bundle principal e resolve
 * para a mesma instância quando o chunk já foi carregado.
 */
async function resetInternalOperatorVerdict(): Promise<boolean> {
  try {
    const { useInternalOperator } = await import("@/internal/guard/use-internal-operator")
    useInternalOperator.getState().reset()
    return true
  } catch {
    return false
  }
}

export function SetPasswordPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const origem = searchParams.get("origem") === "recuperacao" ? "recuperacao" : "convite"
  // `?retorno=` só é honrado no convite; sanitizeReturnTo barra URL livre,
  // //host e travessia. Recuperação sempre cai na raiz do tenant.
  const retorno = origem === "convite" ? sanitizeReturnTo(searchParams.get("retorno"), "/") : "/"

  const [sessionCheck, setSessionCheck] = React.useState<SessionCheck>("checking")
  const [showPassword, setShowPassword] = React.useState(false)
  const [serverError, setServerError] = React.useState<string | null>(null)

  React.useEffect(() => {
    let active = true
    void getPasswordIntent()
      .then((intent) => {
        if (!active) return
        // Sem prova do link em memória a intenção pode estar ativa no servidor,
        // mas falha fechado: pede para reabrir o link.
        setSessionCheck(intent?.estado === "ativo" && getAuthIntentProof() ? "present" : "absent")
      })
      .catch(() => {
        if (active) setSessionCheck("absent")
      })
    return () => {
      active = false
    }
  }, [])

  const schema = React.useMemo(
    () =>
      z.object({
        password: z
          .string()
          .min(1, t("auth.setPassword.errors.empty"))
          .refine(
            (value) => [...value].length >= 15 && [...value].length <= 64,
            t("auth.setPassword.errors.tooShort"),
          ),
      }),
    [t],
  )

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<{ password: string }>({
    resolver: zodResolver(schema),
    defaultValues: { password: "" },
    mode: "onBlur",
  })

  const passwordValue = watch("password") ?? ""

  const onSubmit = async (values: { password: string }) => {
    setServerError(null)
    const proof = getAuthIntentProof()
    if (!proof) {
      navigate("/link-expirado?motivo=sem-sessao", { replace: true })
      return
    }
    try {
      await postPasswordSet({ intentId: proof.intentId, token: proof.token, password: values.password })
      // Consumo atômico no backend: cookie da intenção já foi limpo na resposta.
      clearAuthIntentProof()
      clearAuthIntentHint()
      toast.success(t("auth.setPassword.successTitle"), {
        description: t("auth.setPassword.successDescription"),
      })
      if (await resetInternalOperatorVerdict()) {
        navigate(retorno, { replace: true })
        return
      }
      const destino = new URL(window.location.href)
      destino.hash = retorno
      window.location.replace(destino.toString())
    } catch (error) {
      const reason = error instanceof AuthFlowRequestError ? error.reason : "network"
      if (reason === "expired" || reason === "consumed" || reason === "invalid") {
        setServerError(t(reason === "expired" ? "auth.setPassword.errors.sessionExpired" : "auth.setPassword.errors.generic"))
        navigate(`/link-expirado?motivo=${reason === "consumed" ? "consumido" : "expirado"}`, { replace: true })
        return
      }
      if (reason === "login-required") {
        setServerError(t("auth.setPassword.errors.sessionExpired"))
        window.setTimeout(() => navigate("/link-expirado?motivo=sem-sessao", { replace: true }), 0)
        return
      }
      const key =
        reason === "rate-limited"
          ? "auth.setPassword.errors.rateLimited"
          : reason === "invalid-field"
            ? "auth.setPassword.errors.weak"
            : reason === "network"
              ? "auth.setPassword.errors.network"
              : "auth.setPassword.errors.generic"
      setServerError(t(key))
    }
  }

  if (sessionCheck === "checking") {
    return <RouteSkeleton label={t("shell.verifyingSession")} />
  }

  if (sessionCheck === "absent") {
    return <Navigate to="/link-expirado?motivo=sem-sessao" replace />
  }

  const title =
    origem === "recuperacao" ? t("auth.setPassword.recoveryTitle") : t("auth.setPassword.inviteTitle")
  const subtitle =
    origem === "recuperacao"
      ? t("auth.setPassword.recoverySubtitle")
      : t("auth.setPassword.inviteSubtitle")

  return (
    <AuthShell contentClassName="max-w-md">
      <form className="flex flex-col gap-6" onSubmit={handleSubmit(onSubmit)} noValidate>
        <FieldGroup>
          <div className="flex flex-col items-center gap-1 text-center">
            <h1 className="text-2xl font-bold tracking-tight text-foreground">{title}</h1>
            <p className="text-sm text-balance text-muted-foreground">{subtitle}</p>
          </div>

          {serverError ? (
            <div
              role="alert"
              aria-live="assertive"
              className="rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive"
            >
              {serverError}
            </div>
          ) : null}

          <Field>
            <FieldLabel htmlFor="new-password">{t("auth.setPassword.label")}</FieldLabel>
            <div className="relative">
              <Input
                id="new-password"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                autoFocus
                aria-invalid={!!errors.password}
                aria-describedby="new-password-hint"
                {...register("password")}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={t(showPassword ? "auth.hidePassword" : "auth.showPassword")}
                aria-pressed={showPassword}
                className="absolute right-2 top-1/2 flex min-h-11 min-w-11 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {showPassword ? (
                  <EyeOff className="size-4" aria-hidden="true" />
                ) : (
                  <Eye className="size-4" aria-hidden="true" />
                )}
              </button>
            </div>
            <FieldDescription id="new-password-hint">{t("auth.setPassword.hint")}</FieldDescription>
            <FieldError id="new-password-error" errors={[errors.password]} />
            <PasswordStrengthMeter password={passwordValue} />
          </Field>

          <Field>
            <Button type="submit" disabled={isSubmitting} className="h-11 w-full font-semibold">
              {isSubmitting ? (
                <>
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  {t("auth.setPassword.saving")}
                </>
              ) : (
                t("auth.setPassword.submit")
              )}
            </Button>
          </Field>
        </FieldGroup>
      </form>
    </AuthShell>
  )
}
