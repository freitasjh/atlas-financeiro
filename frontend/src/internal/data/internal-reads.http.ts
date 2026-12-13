/**
 * Client HTTP das 13 leituras admin (ADR-001 reads-borda, RF-10).
 *
 * Única borda de leitura do painel interno: mapeia o nome legado da RPC
 * (`admin_list_tenants`…) para a rota GET `/admin/reads/*` do control-plane,
 * desempacota o envelope `{version:'v1', data}` preservando a forma da tela
 * (array/objeto/escalar) e traduz o erro nomeado do envelope em
 * `InternalAdminReadError` — nunca corpo cru, nunca PII. Bearer e o refresh
 * único em 401 são do `internalFetch` (ADR fatia 1); nenhum header é montado
 * à mão aqui além do `Accept`.
 *
 * Args legados (`p_*`) das páginas são traduzidos para query/path; campo
 * fora da lista do endpoint (incl. campo de dono) é rejeitado **antes** da
 * rede, nomeando o campo. Escrita e recuperação **não** passam por aqui.
 */

import {
  adminCountTenantsEnvelope,
  adminGetTenantBillingEnvelope,
  adminGetTenantEnvelope,
  adminInviteQuotaEnvelope,
  adminListAuditEnvelope,
  adminListMembersEnvelope,
  adminListPendingInvitesEnvelope,
  adminListTenantsEnvelope,
  adminListTenantSwitchesEnvelope,
  adminMrrSummaryEnvelope,
  adminTenantOnboardingStateEnvelope,
  adminTenantUsageEnvelope,
  adminUsageSeriesEnvelope,
} from "@/contract/v1"
import { INTERNAL_API_BASE, internalJson } from "./internal-http"

export class InternalAdminReadError extends Error {
  readonly code: string
  readonly status: number
  readonly field?: string

  constructor(code: string, status: number, field?: string) {
    super(code)
    this.name = "InternalAdminReadError"
    this.code = code
    this.status = status
    this.field = field
  }
}

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/

function invalid(field: string): InternalAdminReadError {
  return new InternalAdminReadError("admin-read-invalid-request", 400, field)
}

function assertAllowedKeys(args: Record<string, unknown>, allowed: readonly string[]): void {
  for (const key of Object.keys(args)) {
    if (!allowed.includes(key)) throw invalid(key)
  }
}

function pick(args: Record<string, unknown>, legacy: string, modern?: string): unknown {
  return args[legacy] ?? (modern !== undefined ? args[modern] : undefined)
}

function queryString(entries: ReadonlyArray<readonly [string, unknown]>): string {
  const params = new URLSearchParams()
  for (const [key, value] of entries) {
    if (value === null || value === undefined) continue
    params.append(key, String(value))
  }
  const text = params.toString()
  return text.length > 0 ? `?${text}` : ""
}

function tenantPathSegment(
  args: Record<string, unknown>,
  missingCode = "admin-read-invalid-request",
): string {
  const tenant = pick(args, "p_tenant", "tenantId")
  if (typeof tenant !== "string" || tenant.length === 0) {
    throw new InternalAdminReadError(missingCode, 400, "p_tenant")
  }
  if (!UUID_RE.test(tenant)) throw invalid("p_tenant")
  return encodeURIComponent(tenant)
}

interface SafeParser<T> {
  safeParse(input: unknown): { success: true; data: T } | { success: false }
}

interface ReadRoute {
  envelope: SafeParser<{ version: "v1"; data: unknown }>
  buildPath: (args: Record<string, unknown>) => string
}

const TENANT_KEYS = ["p_tenant", "tenantId"] as const

function tenantRoute(
  envelope: ReadRoute["envelope"],
  suffix: string,
  missingCode?: string,
): ReadRoute {
  return {
    envelope,
    buildPath: (args) => {
      assertAllowedKeys(args, TENANT_KEYS)
      return `${INTERNAL_API_BASE}/admin/reads/tenants/${tenantPathSegment(args, missingCode)}${suffix}`
    },
  }
}

export const INTERNAL_READ_HTTP_ROUTES: Record<string, ReadRoute> = {
  admin_list_tenants: {
    envelope: adminListTenantsEnvelope,
    buildPath: (args) => {
      assertAllowedKeys(args, ["p_search", "search", "p_status", "status", "p_sort", "sort", "p_dir", "dir", "p_limit", "limit", "p_offset", "offset"])
      return `${INTERNAL_API_BASE}/admin/reads/tenants${queryString([
        ["search", pick(args, "p_search", "search")],
        ["status", pick(args, "p_status", "status")],
        ["sort", pick(args, "p_sort", "sort")],
        ["dir", pick(args, "p_dir", "dir")],
        ["limit", pick(args, "p_limit", "limit")],
        ["offset", pick(args, "p_offset", "offset")],
      ])}`
    },
  },
  admin_count_tenants: {
    envelope: adminCountTenantsEnvelope,
    buildPath: (args) => {
      assertAllowedKeys(args, ["p_search", "search", "p_status", "status"])
      return `${INTERNAL_API_BASE}/admin/reads/tenants/count${queryString([
        ["search", pick(args, "p_search", "search")],
        ["status", pick(args, "p_status", "status")],
      ])}`
    },
  },
  admin_get_tenant: tenantRoute(adminGetTenantEnvelope, ""),
  admin_list_members: tenantRoute(adminListMembersEnvelope, "/members"),
  list_admin_audit_page: {
    envelope: adminListAuditEnvelope,
    buildPath: (args) => {
      assertAllowedKeys(args, ["p_tenant", "tenant", "p_action", "action", "p_limit", "limit", "p_offset", "offset"])
      return `${INTERNAL_API_BASE}/admin/reads/audit${queryString([
        ["tenant", pick(args, "p_tenant", "tenant")],
        ["action", pick(args, "p_action", "action")],
        ["limit", pick(args, "p_limit", "limit")],
        ["offset", pick(args, "p_offset", "offset")],
      ])}`
    },
  },
  admin_get_tenant_billing: tenantRoute(adminGetTenantBillingEnvelope, "/billing"),
  // `p_tenant` obrigatório no v1 (D-04): sem ele, nem a URL é montada.
  get_tenant_usage: tenantRoute(adminTenantUsageEnvelope, "/usage", "usage-tenant-required"),
  admin_list_tenant_switches: {
    envelope: adminListTenantSwitchesEnvelope,
    buildPath: (args) => {
      assertAllowedKeys(args, ["p_tenant", "tenant", "p_limit", "limit", "p_offset", "offset"])
      return `${INTERNAL_API_BASE}/admin/reads/tenant-switches${queryString([
        ["tenant", pick(args, "p_tenant", "tenant")],
        ["limit", pick(args, "p_limit", "limit")],
        ["offset", pick(args, "p_offset", "offset")],
      ])}`
    },
  },
  admin_usage_series: {
    envelope: adminUsageSeriesEnvelope,
    buildPath: (args) => {
      assertAllowedKeys(args, ["p_from", "from", "p_to", "to", "p_tenant", "tenant"])
      return `${INTERNAL_API_BASE}/admin/reads/usage-series${queryString([
        ["from", pick(args, "p_from", "from")],
        ["to", pick(args, "p_to", "to")],
        ["tenant", pick(args, "p_tenant", "tenant")],
      ])}`
    },
  },
  admin_mrr_summary: {
    envelope: adminMrrSummaryEnvelope,
    buildPath: (args) => {
      assertAllowedKeys(args, ["p_competencia", "competencia"])
      return `${INTERNAL_API_BASE}/admin/reads/mrr-summary${queryString([
        ["competencia", pick(args, "p_competencia", "competencia")],
      ])}`
    },
  },
  admin_list_pending_invites: {
    envelope: adminListPendingInvitesEnvelope,
    buildPath: (args) => {
      assertAllowedKeys(args, ["p_limit", "limit", "p_offset", "offset"])
      return `${INTERNAL_API_BASE}/admin/reads/pending-invites${queryString([
        ["limit", pick(args, "p_limit", "limit")],
        ["offset", pick(args, "p_offset", "offset")],
      ])}`
    },
  },
  admin_tenant_onboarding_state: tenantRoute(adminTenantOnboardingStateEnvelope, "/onboarding-state"),
  admin_invite_quota: {
    envelope: adminInviteQuotaEnvelope,
    buildPath: (args) => {
      assertAllowedKeys(args, [])
      return `${INTERNAL_API_BASE}/admin/reads/invite-quota`
    },
  },
}

/**
 * Lê uma das 13 leituras via HTTP v1 e devolve `data` desempacotado.
 * Erro do envelope vira `InternalAdminReadError` com o rótulo nomeado
 * (401/403 `operator-*`, 404 `tenant-not-found`, 400 de campo/whitelist,
 * 500 `plan-limits-missing`/`admin-read-overflow`) — a fachada decide o
 * mapeamento para o estado da tela.
 */
export async function readInternalHttp<T = unknown>(
  name: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  const route = INTERNAL_READ_HTTP_ROUTES[name]
  if (route === undefined) throw invalid("rpc")
  const result = await internalJson(route.envelope, route.buildPath(args), {
    method: "GET",
    headers: { Accept: "application/json" },
  })
  if (!result.ok) throw new InternalAdminReadError(result.error, result.status, result.field)
  return result.data.data as T
}
