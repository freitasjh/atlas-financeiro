// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  clearInternalTokens,
  setInternalTokens,
} from "../internal-http"
import {
  InternalAdminReadError,
  INTERNAL_READ_HTTP_ROUTES,
  readInternalHttp,
} from "../internal-reads.http"

const TENANT = "11111111-1111-4111-8111-111111111111"
const USER = "22222222-2222-4222-8222-222222222222"

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  })
}

function envelope(data: unknown) {
  return { version: "v1", data }
}

let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  clearInternalTokens()
  setInternalTokens({ access: "access-1", refresh: "refresh-1" })
  fetchMock = vi.fn()
  vi.stubGlobal("fetch", fetchMock)
})

afterEach(() => {
  clearInternalTokens()
  vi.unstubAllGlobals()
})

const ROUTE_CASES = [
  {
    name: "admin_list_tenants",
    args: { p_search: "atlas", p_status: "active", p_sort: "name", p_dir: "asc", p_limit: 20, p_offset: 40 },
    suffix: "/admin/reads/tenants?search=atlas&status=active&sort=name&dir=asc&limit=20&offset=40",
    data: [
      {
        id: TENANT, kind: "pj", cpf: null, cnpj: "123", razao_social: "Atlas", nome_fantasia: null,
        plan_id: "pro", subscription_status: "active", created_at: "2026-01-01T00:00:00Z", owner_user_id: USER,
      },
    ],
  },
  {
    name: "admin_count_tenants",
    args: { p_search: "atlas", p_status: null },
    suffix: "/admin/reads/tenants/count?search=atlas",
    data: 3,
  },
  {
    name: "admin_get_tenant",
    args: { p_tenant: TENANT },
    suffix: `/admin/reads/tenants/${TENANT}`,
    data: [
      {
        id: TENANT, kind: "pj", document: "123", razao_social: "Atlas", nome_fantasia: null,
        plan_id: "pro", subscription_status: "active", created_at: "2026-01-01T00:00:00Z",
      },
    ],
  },
  {
    name: "admin_list_members",
    args: { p_tenant: TENANT },
    suffix: `/admin/reads/tenants/${TENANT}/members`,
    data: [{ user_id: USER, role: "owner", created_at: "2026-01-01T00:00:00Z" }],
  },
  {
    name: "list_admin_audit_page",
    args: { p_tenant: TENANT, p_action: "change_plan", p_limit: 20, p_offset: 0 },
    suffix: `/admin/reads/audit?tenant=${TENANT}&action=change_plan&limit=20&offset=0`,
    data: [
      {
        id: USER, actor_id: USER, target_id: null, tenant_id: TENANT, action: "change_plan",
        from_value: null, to_value: null, reason: null, at: "2026-01-01T00:00:00Z",
      },
    ],
  },
  {
    name: "admin_get_tenant_billing",
    args: { p_tenant: TENANT },
    suffix: `/admin/reads/tenants/${TENANT}/billing`,
    data: { subscription: null, invoices: { items: [], total: 0 }, usage: null },
  },
  {
    name: "get_tenant_usage",
    args: { p_tenant: TENANT },
    suffix: `/admin/reads/tenants/${TENANT}/usage`,
    data: [{ resource: "transactions", used: 2, limit_max: null }],
  },
  {
    name: "admin_list_tenant_switches",
    args: { p_tenant: TENANT, p_limit: 10, p_offset: 0 },
    suffix: `/admin/reads/tenant-switches?tenant=${TENANT}&limit=10&offset=0`,
    data: [
      { actor_id: USER, from_tenant_id: null, to_tenant_id: TENANT, switched_at: "2026-01-01T00:00:00Z", source: "manual" },
    ],
  },
  {
    name: "admin_usage_series",
    args: { p_from: "2026-01-01", p_to: "2026-03-01", p_tenant: TENANT },
    suffix: `/admin/reads/usage-series?from=2026-01-01&to=2026-03-01&tenant=${TENANT}`,
    data: [{ competencia: "2026-01-01", tenant_id: TENANT, events: 7 }],
  },
  {
    name: "admin_mrr_summary",
    args: { p_competencia: "2026-01-01" },
    suffix: "/admin/reads/mrr-summary?competencia=2026-01-01",
    data: { competencia: "2026-01-01", mrr_cents: 100, active_count: 1, past_due_count: 0, overdue_cents: 0, overdue_count: 0 },
  },
  {
    name: "admin_list_pending_invites",
    args: { p_limit: 20, p_offset: 20 },
    suffix: "/admin/reads/pending-invites?limit=20&offset=20",
    data: [{ invited_user_id: USER, requested_at: "2026-01-01T00:00:00Z", age_hours: 24, state: "pending" }],
  },
  {
    name: "admin_tenant_onboarding_state",
    args: { p_tenant: TENANT },
    suffix: `/admin/reads/tenants/${TENANT}/onboarding-state`,
    data: [{ tenant_id: TENANT, state: "onboarding-complete", missing: null }],
  },
  {
    name: "admin_invite_quota",
    args: {},
    suffix: "/admin/reads/invite-quota",
    data: 20,
  },
] as const

describe("whenLegacyReadIsCalled_thenHttpV1RouteCarriesQueryAndUnwrapsData", () => {
  it.each(ROUTE_CASES)("$name ⇒ $suffix", async ({ name, args, suffix, data }) => {
    fetchMock.mockResolvedValue(json(envelope(data)))

    const result = await readInternalHttp(name, args)

    expect(result).toEqual(data)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [path, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(path.endsWith(suffix)).toBe(true)
    expect(init.method ?? "GET").toBe("GET")
    expect(init.credentials).toBe("omit")
    const headers = init.headers as Record<string, string>
    expect(headers.Authorization).toBe("Bearer access-1")
  })

  it("mapa nomeado cobre exatamente as 13 leituras, switches incluído sem tela", () => {
    expect(Object.keys(INTERNAL_READ_HTTP_ROUTES).sort()).toEqual(
      ROUTE_CASES.map((c) => c.name).sort(),
    )
  })

  it("args nulos são omitidos da query (não viram 'null')", async () => {
    fetchMock.mockResolvedValue(json(envelope(0)))
    await readInternalHttp("admin_count_tenants", { p_search: null, p_status: null })
    const [path] = fetchMock.mock.calls[0] as [string]
    expect(path.endsWith("/admin/reads/tenants/count")).toBe(true)
  })
})

describe("whenArgsViolateContract_thenNamedErrorBeforeNetwork", () => {
  it("get_tenant_usage sem p_tenant ⇒ usage-tenant-required 400 campo p_tenant, sem fetch", async () => {
    const failure = await readInternalHttp("get_tenant_usage", {}).catch((e: unknown) => e)
    expect(failure).toBeInstanceOf(InternalAdminReadError)
    expect(failure).toMatchObject({ code: "usage-tenant-required", status: 400, field: "p_tenant" })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("campo de dono ⇒ admin-read-invalid-request 400 nomeando o campo, sem fetch", async () => {
    const failure = await readInternalHttp("admin_list_tenants", { user_id: USER }).catch((e: unknown) => e)
    expect(failure).toBeInstanceOf(InternalAdminReadError)
    expect(failure).toMatchObject({ code: "admin-read-invalid-request", status: 400, field: "user_id" })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("tenant inválido em rota de path ⇒ erro nomeado sem montar URL", async () => {
    const failure = await readInternalHttp("admin_get_tenant", { p_tenant: "not-a-uuid" }).catch((e: unknown) => e)
    expect(failure).toBeInstanceOf(InternalAdminReadError)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe("whenServerFails_thenNamedErrorWithoutRawBody", () => {
  it.each([
    { status: 404, body: { version: "v1", error: "tenant-not-found" }, code: "tenant-not-found" },
    { status: 403, body: { version: "v1", error: "operator-mfa-required" }, code: "operator-mfa-required" },
    { status: 403, body: { version: "v1", error: "operator-not-admin" }, code: "operator-not-admin" },
    { status: 401, body: { version: "v1", error: "operator-unauthenticated" }, code: "operator-unauthenticated" },
    { status: 500, body: { version: "v1", error: "plan-limits-missing" }, code: "plan-limits-missing" },
    { status: 500, body: { version: "v1", error: "admin-read-overflow" }, code: "admin-read-overflow" },
    { status: 400, body: { version: "v1", error: "tenant-sort-invalid", field: "sort" }, code: "tenant-sort-invalid", field: "sort" },
  ])("HTTP $status $code ⇒ erro nomeado sem eco", async ({ status, body, code, field }) => {
    fetchMock.mockResolvedValue(json(body, status))
    const failure = await readInternalHttp("admin_list_tenants", {}).catch((e: unknown) => e)
    expect(failure).toBeInstanceOf(InternalAdminReadError)
    expect(failure).toMatchObject({ code, status, ...(field ? { field } : {}) })
    expect((failure as Error).message).toBe(code)
  })

  it("envelope fora do schema ⇒ operator-invalid-response", async () => {
    fetchMock.mockResolvedValue(json({ version: "v1", data: [{ unexpected: true }] }))
    const failure = await readInternalHttp("admin_count_tenants", {}).catch((e: unknown) => e)
    expect(failure).toBeInstanceOf(InternalAdminReadError)
    expect(failure).toMatchObject({ code: "operator-invalid-response" })
  })

  it("billing com chave de provedor externo é rejeitada pelo schema estrito", async () => {
    fetchMock.mockResolvedValue(
      json(envelope({ subscription: null, invoices: { items: [], total: 0 }, usage: null, psp_x: "leak" })),
    )
    const failure = await readInternalHttp("admin_get_tenant_billing", { p_tenant: TENANT }).catch((e: unknown) => e)
    expect(failure).toMatchObject({ code: "operator-invalid-response" })
  })
})
