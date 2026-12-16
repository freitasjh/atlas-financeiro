/**
 * Client HTTP das escritas admin (ADR-001 writes-borda RF-11; convites
 * ADR-001 invite-borda RF-06/RF-12).
 *
 * Única borda de escrita do painel interno: mapeia o nome legado da escrita
 * para a rota `/admin/writes/*` do control-plane, desempacota o envelope
 * `{version:'v1', data}` preservando a forma da tela (objeto do override com
 * `rejected` como outcome em 200, `{registered:true}` do register ainda sem
 * tela, booleano do cancel só-trilha legado, string de estado do repair) e
 * traduz o erro nomeado do envelope em `InternalAdminWriteError` — nunca
 * corpo cru, nunca PII. Bearer e o refresh único em 401 são do
 * `internalFetch`; nenhum header é montado à mão aqui além de
 * `Content-Type`/`Accept`.
 *
 * Convites (fatia invite-borda, sem UI de convidar — D-02): `admin_invite_user`
 * (POST `/admin/writes/invites`, só `{email}`) e `admin_delete_invited_user`
 * (DELETE `/admin/writes/invites/:userId`, cancel+delete; o botão da tela de
 * tenants usa esta rota via fachada). A rota legada só-trilha
 * `admin_cancel_invite` (POST `/admin/writes/invite-cancellations`) fica
 * **intocada e declarada legada** nesta fatia — destino em fatia própria
 * (Q-05). Os wrappers tipados `inviteUserInternalHttp` /
 * `deleteInvitedUserInternalHttp` delegam às rotas nomeadas.
 *
 * Args legados (`p_*`) das páginas são traduzidos para path/corpo; campo fora
 * da lista do endpoint (incl. campo de dono e parâmetros fora do v1) é
 * rejeitado **antes** da rede, nomeando o campo. Leituras e recuperação não
 * passam por aqui.
 */

import {
  adminInviteCancellationEnvelope,
  adminInviteDeletionEnvelope,
  adminInviteEnvelope,
  adminOnboardingRepairEnvelope,
  adminQuotaOverrideEnvelope,
  adminSubscriptionOverrideEnvelope,
  type AdminInviteDeletionResult,
  type AdminInviteResult,
} from "@/contract/v1"
import { INTERNAL_API_BASE, internalJson } from "./internal-http"

export class InternalAdminWriteError extends Error {
  readonly code: string
  readonly status: number
  readonly field?: string
  readonly retryAfterSeconds?: number

  constructor(code: string, status: number, field?: string, retryAfterSeconds?: number) {
    super(code)
    this.name = "InternalAdminWriteError"
    this.code = code
    this.status = status
    this.field = field
    this.retryAfterSeconds = retryAfterSeconds
  }
}

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/

function invalid(field: string): InternalAdminWriteError {
  return new InternalAdminWriteError("admin-write-invalid-request", 400, field)
}

function assertAllowedKeys(args: Record<string, unknown>, allowed: readonly string[]): void {
  for (const key of Object.keys(args)) {
    if (!allowed.includes(key)) throw invalid(key)
  }
}

function pick(args: Record<string, unknown>, legacy: string, modern?: string): unknown {
  return args[legacy] ?? (modern !== undefined ? args[modern] : undefined)
}

function requiredUuid(args: Record<string, unknown>, legacy: string, modern?: string): string {
  const value = pick(args, legacy, modern)
  if (typeof value !== "string" || !UUID_RE.test(value)) throw invalid(legacy)
  return value
}

function requiredString(args: Record<string, unknown>, legacy: string, modern?: string): string {
  const value = pick(args, legacy, modern)
  if (typeof value !== "string" || value.length === 0) throw invalid(legacy)
  return value
}

function optionalString(args: Record<string, unknown>, legacy: string, modern?: string): string | undefined {
  const value = pick(args, legacy, modern)
  if (value === null || value === undefined) return undefined
  if (typeof value !== "string") throw invalid(legacy)
  return value
}

interface SafeParser<T> {
  safeParse(input: unknown): { success: true; data: T } | { success: false }
}

interface WriteRoute {
  envelope: SafeParser<{ version: "v1"; data: unknown }>
  method?: "POST" | "DELETE"
  build: (args: Record<string, unknown>) => { path: string; body?: Record<string, unknown> }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function tenantSegment(args: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const value = args[key]
    if (value !== undefined) {
      if (typeof value !== "string" || !UUID_RE.test(value)) throw invalid(key)
      return encodeURIComponent(value)
    }
  }
  throw invalid(keys[0] ?? "p_tenant")
}

export const INTERNAL_WRITE_HTTP_ROUTES = {
  admin_override_subscription: {
    envelope: adminSubscriptionOverrideEnvelope,
    build: (args) => {
      assertAllowedKeys(args, ["p_tenant", "tenantId", "p_plan", "plan", "p_status", "status", "p_reason", "reason"])
      const body: Record<string, unknown> = {}
      const plan = optionalString(args, "p_plan", "plan")
      if (plan !== undefined) body.plan = plan
      const status = optionalString(args, "p_status", "status")
      if (status !== undefined) body.status = status
      body.reason = requiredString(args, "p_reason", "reason")
      return {
        path: `${INTERNAL_API_BASE}/admin/writes/tenants/${tenantSegment(args, "p_tenant", "tenantId")}/subscription-override`,
        body,
      }
    },
  },
  admin_register_override: {
    envelope: adminQuotaOverrideEnvelope,
    build: (args) => {
      assertAllowedKeys(args, ["p_tenant_id", "p_tenant", "tenantId", "p_resource_type", "resourceType", "p_reason", "reason"])
      const tenant = tenantSegment(args, "p_tenant_id", "p_tenant", "tenantId")
      return {
        path: `${INTERNAL_API_BASE}/admin/writes/tenants/${tenant}/quota-overrides`,
        body: {
          resourceType: requiredString(args, "p_resource_type", "resourceType"),
          reason: requiredString(args, "p_reason", "reason"),
        },
      }
    },
  },
  // Legado só-trilha (fatia 3), declarado: intocado nesta fatia (Q-05).
  admin_cancel_invite: {
    envelope: adminInviteCancellationEnvelope,
    build: (args) => {
      assertAllowedKeys(args, ["p_target", "targetUserId"])
      return {
        path: `${INTERNAL_API_BASE}/admin/writes/invite-cancellations`,
        body: { targetUserId: requiredUuid(args, "p_target", "targetUserId") },
      }
    },
  },
  admin_invite_user: {
    envelope: adminInviteEnvelope,
    build: (args) => {
      assertAllowedKeys(args, ["email"])
      const email = requiredString(args, "email")
      if (email.length > 254 || !EMAIL_RE.test(email)) throw invalid("email")
      return {
        path: `${INTERNAL_API_BASE}/admin/writes/invites`,
        body: { email },
      }
    },
  },
  admin_delete_invited_user: {
    envelope: adminInviteDeletionEnvelope,
    method: "DELETE",
    build: (args) => {
      assertAllowedKeys(args, ["p_target", "targetUserId", "userId"])
      const field =
        args.p_target !== undefined ? "p_target" : args.targetUserId !== undefined ? "targetUserId" : "userId"
      const userId = requiredUuid(args, field)
      return {
        path: `${INTERNAL_API_BASE}/admin/writes/invites/${encodeURIComponent(userId)}`,
      }
    },
  },
  admin_repair_tenant_onboarding: {
    envelope: adminOnboardingRepairEnvelope,
    build: (args) => {
      assertAllowedKeys(args, ["p_tenant", "tenantId"])
      return {
        path: `${INTERNAL_API_BASE}/admin/writes/tenants/${tenantSegment(args, "p_tenant", "tenantId")}/onboarding-repair`,
        body: {},
      }
    },
  },
} satisfies Record<string, WriteRoute>

/**
 * Executa uma das escritas via HTTP v1 e devolve `data` desempacotado.
 * Erro do envelope vira `InternalAdminWriteError` com o rótulo nomeado
 * (400 de campo/whitelist, 401/403 `operator-*`, 404, 409 de vínculo/guarda
 * — incl. `invite-not-pending` —, 429 `invite-rate-limited` com
 * `retryAfterSeconds`, 502/500 `admin-invite-failed`) — a fachada decide o
 * mapeamento para o estado da tela.
 */
export async function writeInternalHttp<T = unknown>(
  name: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  const route = INTERNAL_WRITE_HTTP_ROUTES[name as keyof typeof INTERNAL_WRITE_HTTP_ROUTES] as unknown as
    | WriteRoute
    | undefined
  if (route === undefined) throw invalid("rpc")
  const { path, body } = route.build(args)
  const init: RequestInit = {
    method: route.method ?? "POST",
    headers: {
      Accept: "application/json",
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
  }
  if (body !== undefined) init.body = JSON.stringify(body)
  const result = await internalJson<{ version: "v1"; data: unknown }>(
    route.envelope as SafeParser<{ version: "v1"; data: unknown }>,
    path,
    init,
  )
  if (!result.ok) {
    throw new InternalAdminWriteError(result.error, result.status, result.field, result.retryAfterSeconds)
  }
  return result.data.data as T
}

/** Convite por e-mail via HTTP v1 (sem consumidor de UI nesta fatia — D-02). */
export async function inviteUserInternalHttp(email: string): Promise<AdminInviteResult> {
  return writeInternalHttp<AdminInviteResult>("admin_invite_user", { email })
}

/** Exclusão do convidado (cancel+delete) via HTTP v1; sem corpo no DELETE. */
export async function deleteInvitedUserInternalHttp(userId: string): Promise<AdminInviteDeletionResult> {
  return writeInternalHttp<AdminInviteDeletionResult>("admin_delete_invited_user", { userId })
}
