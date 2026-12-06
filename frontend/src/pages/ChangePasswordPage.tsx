import { useCallback, useMemo, useState } from "react"
import { CheckCircle2, Eye, EyeOff, Loader2 } from "lucide-react"
import { Link } from "react-router-dom"
import { useTranslation } from "react-i18next"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "zod"

import { cn } from "@/lib/cn"
import { AuthShell } from "@/components/shadcn/auth/auth-shell"
import { PasswordStrengthMeter } from "@/components/shadcn/auth/password-strength-meter"
import { Button } from "@/components/shadcn/ui/button"
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/shadcn/ui/field"
import { Input } from "@/components/shadcn/ui/input"
import {
  AuthFlowRequestError,
  postPasswordChange,
} from "@/modules/auth/service/auth-flows.http"

/** Injetável em stories/testes; produção usa o cliente HTTP via fetchWithAuth. */
export type ChangePasswordResult = (
  currentPassword: string,
  password: string,
) => Promise<void>

export interface ChangePasswordPageProps {
  changePassword?: ChangePasswordResult
  className?: string
}

type Status = "idle" | "submitting" | "error" | "success"

interface FormValues {
  currentPassword: string
  password: string
}

const submitPasswordChange: ChangePasswordResult = (currentPassword, password) =>
  postPasswordChange({ currentPassword, password })

export function ChangePasswordPage({ changePassword = submitPasswordChange, className }: ChangePasswordPageProps) {
  const { t } = useTranslation()
  const [status, setStatus] = useState<Status>("idle")
  const [serverError, setServerError] = useState<string | null>(null)
  const [showPassword, setShowPassword] = useState(false)

  const schema = useMemo(
    () =>
      z.object({
        currentPassword: z.string().min(1, t("auth.changePassword.errors.emptyCurrent")),
        password: z
          .string()
          .min(1, t("auth.changePassword.errors.emptyNew"))
          .refine(
            (value) => [...value].length >= 15 && [...value].length <= 64,
            t("auth.changePassword.errors.passwordLength"),
          ),
      }),
    [t],
  )

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { currentPassword: "", password: "" },
    mode: "onBlur",
  })

  const passwordValue = watch("password") ?? ""

  const onSubmit = useCallback(
    async (values: FormValues) => {
      setStatus("submitting")
      setServerError(null)
      try {
        await changePassword(values.currentPassword, values.password)
        setStatus("success")
      } catch (error) {
        const reason = error instanceof AuthFlowRequestError ? error.reason : "network"
        const key =
          reason === "password-invalid"
            ? "auth.changePassword.errors.currentPassword"
            : reason === "rate-limited"
              ? "auth.changePassword.errors.rateLimited"
              : reason === "login-required"
                ? "auth.changePassword.errors.loginRequired"
                : reason === "network"
                  ? "auth.changePassword.errors.network"
                  : "auth.changePassword.errors.generic"
        setServerError(t(key))
        setStatus("error")
      }
    },
    [changePassword, t],
  )

  if (status === "success") {
    return (
      <AuthShell contentClassName="max-w-md">
        <div role="status" aria-live="polite" className="flex flex-col gap-4 text-center">
          <CheckCircle2 className="mx-auto size-10 text-primary" aria-hidden="true" />
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            {t("auth.changePassword.successTitle")}
          </h1>
          <p className="text-sm text-balance text-muted-foreground">
            {t("auth.changePassword.successBody")}
          </p>
          <Button asChild variant="ghost" className="min-h-11 w-full font-semibold">
            <Link to="/login">{t("auth.changePassword.backToLogin")}</Link>
          </Button>
        </div>
      </AuthShell>
    )
  }

  return (
    <AuthShell contentClassName="max-w-md">
      <form
        className={cn("flex flex-col gap-6", className)}
        onSubmit={handleSubmit(onSubmit)}
        aria-busy={status === "submitting"}
        noValidate
      >
        <FieldGroup>
          <div className="flex flex-col items-center gap-1 text-center">
            <h1 className="text-2xl font-bold tracking-tight text-foreground">
              {t("auth.changePassword.title")}
            </h1>
            <p className="text-sm text-balance text-muted-foreground">
              {t("auth.changePassword.subtitle")}
            </p>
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
            <FieldLabel htmlFor="current-password">
              {t("auth.changePassword.currentPasswordLabel")}
            </FieldLabel>
            <Input
              id="current-password"
              type="password"
              autoComplete="current-password"
              className="h-11 w-full min-w-0"
              aria-invalid={!!errors.currentPassword}
              aria-describedby={errors.currentPassword ? "current-password-error" : undefined}
              {...register("currentPassword")}
            />
            <FieldError id="current-password-error" errors={[errors.currentPassword]} />
          </Field>

          <Field>
            <FieldLabel htmlFor="new-password">{t("auth.changePassword.newPasswordLabel")}</FieldLabel>
            <div className="relative">
              <Input
                id="new-password"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                className="h-11 w-full min-w-0 pr-12"
                aria-invalid={!!errors.password}
                aria-describedby="new-password-error"
                {...register("password")}
              />
              <button
                type="button"
                onClick={() => setShowPassword((current) => !current)}
                aria-label={t(showPassword ? "auth.hidePassword" : "auth.showPassword")}
                aria-pressed={showPassword}
                className="absolute right-2 top-1/2 flex min-h-11 min-w-11 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {showPassword ? (
                  <EyeOff className="size-4" aria-hidden="true" />
                ) : (
                  <Eye className="size-4" aria-hidden="true" />
                )}
              </button>
            </div>
            <p className="text-xs text-muted-foreground">{t("auth.changePassword.hint")}</p>
            <PasswordStrengthMeter password={passwordValue} />
            <FieldError id="new-password-error" errors={[errors.password]} />
          </Field>

          <Field>
            <Button
              type="submit"
              disabled={status === "submitting"}
              className="h-11 w-full font-semibold"
            >
              {status === "submitting" ? (
                <>
                  <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                  {t("auth.changePassword.submitting")}
                </>
              ) : (
                t("auth.changePassword.submit")
              )}
            </Button>
          </Field>
        </FieldGroup>
      </form>
    </AuthShell>
  )
}
