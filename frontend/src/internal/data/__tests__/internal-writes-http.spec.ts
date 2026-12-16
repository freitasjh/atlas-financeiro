// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"

import { clearInternalTokens, setInternalTokens } from "../internal-http"
import {
  InternalAdminWriteError,
  INTERNAL_WRITE_HTTP_ROUTES,
  writeInternalHttp,
} from "../internal-writes.http"

const TENANT = "11111111-1111-4111-8111-111111111111"
const USER = "22222222-2222-4222-8222-222222222222"

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  })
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

function lastCall(): [string, RequestInit] {
  return fetchMock.mock.calls[0] as [string, RequestInit]
}

function bodyOf(init: RequestInit): Record<string, unknown> {
  return JSON.parse(String(init.body ?? "{}")) as Record<string, unknown>
}

describe("whenLegacyWriteIsCalled_thenHttpV1PostCarriesTranslatedBodyAndUnwrapsData", () => {
  it("override aplicado ⇒ POST tenant/subscription-override, plano/status nulos omitidos", async () => {
    const data = { outcome: "applied", reason: null, plan_slug: "pro", status: "active", invoice_id: null }
    fetchMock.mockResolvedValue(json({ version: "v1", data }))
    const result = await writeInternalHttp("admin_override_subscription", {
      p_tenant: TENANT, p_plan: "pro", p_status: null, p_reason: "upgrade comercial",
    })
    expect(result).toEqual(data)
    const [path, init] = lastCall()
    expect(path.endsWith(`/admin/writes/tenants/${TENANT}/subscription-override`)).toBe(true)
    expect(init.method).toBe("POST")
    expect(init.credentials).toBe("omit")
    expect(bodyOf(init)).toEqual({ plan: "pro", reason: "upgrade comercial" })
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer access-1")
  })

  it("rejected do override segue data em 200, nunca erro", async () => {
    const data = { outcome: "rejected", reason: "subscription-transition-invalid", plan_slug: null, status: null, invoice_id: null }
    fetchMock.mockResolvedValue(json({ version: "v1", data }))
    const result = await writeInternalHttp<Record<string, unknown>>("admin_override_subscription", {
      p_tenant: TENANT, p_status: "trial", p_reason: "motivo valido",
    })
    expect(result.outcome).toBe("rejected")
    expect(bodyOf(lastCall()[1])).toEqual({ status: "trial", reason: "motivo valido" })
  })

  it("register sem tela ⇒ POST quota-overrides devolve {registered:true}", async () => {
    fetchMock.mockResolvedValue(json({ version: "v1", data: { registered: true } }))
    const result = await writeInternalHttp("admin_register_override", {
      p_tenant_id: TENANT, p_resource_type: "transactions", p_reason: "motivo longo valido",
    })
    expect(result).toEqual({ registered: true })
    const [path, init] = lastCall()
    expect(path.endsWith(`/admin/writes/tenants/${TENANT}/quota-overrides`)).toBe(true)
    expect(bodyOf(init)).toEqual({ resourceType: "transactions", reason: "motivo longo valido" })
  })

  it("cancel ⇒ POST invite-cancellations com targetUserId; false preservado", async () => {
    fetchMock.mockResolvedValue(json({ version: "v1", data: false }))
    const result = await writeInternalHttp<boolean>("admin_cancel_invite", { p_target: USER })
    expect(result).toBe(false)
    const [path, init] = lastCall()
    expect(path.endsWith("/admin/writes/invite-cancellations")).toBe(true)
    expect(bodyOf(init)).toEqual({ targetUserId: USER })
  })

  it("repair ⇒ POST onboarding-repair com corpo vazio e string de estado", async () => {
    fetchMock.mockResolvedValue(json({ version: "v1", data: "onboarding-complete" }))
    const result = await writeInternalHttp<string>("admin_repair_tenant_onboarding", { p_tenant: TENANT })
    expect(result).toBe("onboarding-complete")
    const [path, init] = lastCall()
    expect(path.endsWith(`/admin/writes/tenants/${TENANT}/onboarding-repair`)).toBe(true)
    expect(bodyOf(init)).toEqual({})
  })

  it("mapa nomeado cobre as 4 escritas + 2 convites (cancel só-trilha legado declarado)", () => {
    expect(Object.keys(INTERNAL_WRITE_HTTP_ROUTES).sort()).toEqual([
      "admin_cancel_invite",
      "admin_delete_invited_user",
      "admin_invite_user",
      "admin_override_subscription",
      "admin_register_override",
      "admin_repair_tenant_onboarding",
    ])
  })
})

describe("whenArgsViolateContract_thenNamedErrorBeforeNetwork", () => {
  it.each([
    { name: "admin_override_subscription", args: { p_tenant: TENANT, p_reason: "motivo valido", p_competencia: "2026-01-01" }, field: "p_competencia" },
    { name: "admin_override_subscription", args: { p_tenant: TENANT, p_reason: "motivo valido", user_id: USER }, field: "user_id" },
    { name: "admin_repair_tenant_onboarding", args: { p_tenant: TENANT, p_contract_version: "v9" }, field: "p_contract_version" },
    { name: "admin_cancel_invite", args: { p_target: USER, p_actor: USER }, field: "p_actor" },
  ])("$name campo $field ⇒ 400 nomeando, sem fetch", async ({ name, args, field }) => {
    const failure = await writeInternalHttp(name, args).catch((e: unknown) => e)
    expect(failure).toBeInstanceOf(InternalAdminWriteError)
    expect(failure).toMatchObject({ code: "admin-write-invalid-request", status: 400, field })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("sem tenant / sem reason / alvo inválido ⇒ nomeado antes da rede", async () => {
    const noTenant = await writeInternalHttp("admin_repair_tenant_onboarding", {}).catch((e: unknown) => e)
    expect(noTenant).toMatchObject({ code: "admin-write-invalid-request", field: "p_tenant" })
    const noReason = await writeInternalHttp("admin_override_subscription", { p_tenant: TENANT }).catch((e: unknown) => e)
    expect(noReason).toMatchObject({ code: "admin-write-invalid-request", field: "p_reason" })
    const badTarget = await writeInternalHttp("admin_cancel_invite", { p_target: "nao-uuid" }).catch((e: unknown) => e)
    expect(badTarget).toMatchObject({ code: "admin-write-invalid-request", field: "p_target" })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe("whenServerFails_thenNamedErrorWithoutRawBody", () => {
  it.each([
    { status: 403, body: { version: "v1", error: "operator-not-admin" }, code: "operator-not-admin" },
    { status: 403, body: { version: "v1", error: "operator-mfa-required" }, code: "operator-mfa-required" },
    { status: 401, body: { version: "v1", error: "operator-unauthenticated" }, code: "operator-unauthenticated" },
    { status: 400, body: { version: "v1", error: "tenant-reason-invalid" }, code: "tenant-reason-invalid" },
    { status: 404, body: { version: "v1", error: "tenant-not-found" }, code: "tenant-not-found" },
    { status: 409, body: { version: "v1", error: "invite-not-pending" }, code: "invite-not-pending" },
    { status: 409, body: { version: "v1", error: "tenant-onboarding-membership-role-manual" }, code: "tenant-onboarding-membership-role-manual" },
    { status: 500, body: { version: "v1", error: "admin-write-failed" }, code: "admin-write-failed" },
  ])("HTTP $status $code ⇒ erro nomeado sem eco", async ({ status, body, code }) => {
    fetchMock.mockResolvedValue(json(body, status))
    const failure = await writeInternalHttp("admin_cancel_invite", { p_target: USER }).catch((e: unknown) => e)
    expect(failure).toBeInstanceOf(InternalAdminWriteError)
    expect(failure).toMatchObject({ code, status })
    expect((failure as Error).message).toBe(code)
  })

  it("envelope fora do schema ⇒ operator-invalid-response", async () => {
    fetchMock.mockResolvedValue(json({ version: "v1", data: { inesperado: true } }))
    const failure = await writeInternalHttp("admin_cancel_invite", { p_target: USER }).catch((e: unknown) => e)
    expect(failure).toMatchObject({ code: "operator-invalid-response" })
  })
})

describe("whenWriteClientSourceIsScanned_thenNoLegacyRpcCallRemains", () => {
  it("internal-writes.http.ts e internal-client.ts sem chamada de RPC legada (substituta de G-02)", () => {
    const dir = dirname(fileURLToPath(import.meta.url))
    const needle = ".rp" + "c("
    for (const file of ["../internal-writes.http.ts", "../internal-client.ts"]) {
      const text = readFileSync(join(dir, file), "utf8")
      expect(text.includes(needle), file).toBe(false)
    }
  })
})
