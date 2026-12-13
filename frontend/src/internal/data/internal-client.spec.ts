// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const { rpc, getSession } = vi.hoisted(() => ({ rpc: vi.fn(), getSession: vi.fn() }))

vi.mock("@/lib/supabase", () => ({ supabase: { rpc, auth: { getSession } } }))

import {
  INTERNAL_READ_RPCS,
  INTERNAL_WRITE_RPCS,
  InternalAdminReadError,
  InternalGateDeniedError,
  InternalRpcNotAllowedError,
  mapInternalGateError,
  readInternalRpc,
  writeInternalRpc,
} from "./internal-client"

const TENANT_ID = "11111111-1111-4111-8111-111111111111"
const OWNER_ID = "22222222-2222-4222-8222-222222222222"

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  })
}

let fetchMock: ReturnType<typeof vi.fn>

function stubReadsFetch() {
  fetchMock = vi.fn()
  vi.stubGlobal("fetch", fetchMock)
  return fetchMock
}
import {
  configureOperatorRuntime,
  setOperatorClock,
  useInternalOperator,
  type OperatorWireResult,
} from "@/internal/guard/use-internal-operator"

const OPERATOR_WIRE: OperatorWireResult = {
  status: 200,
  body: { id: "u-1", role: "super_admin", mfa: true, aal: "aal2" },
  failure: null,
}

const DENIED_WIRE: OperatorWireResult = {
  status: 403,
  body: { is_operator: false },
  failure: null,
}

function configureOperator(wire: OperatorWireResult, verifySpy = vi.fn(async () => wire)) {
  configureOperatorRuntime({
    sessionKey: async () => ({ userId: "u-1", aalKey: "aal2" }),
    verify: verifySpy,
  })
  return verifySpy
}

beforeEach(() => {
  // Sessão legada de dados presente: o caminho de RPC admin segue vivo.
  getSession.mockResolvedValue({ data: { session: { access_token: "legacy" } } })
})

describe("whenRpcNameIsChecked_thenAllowlistIsClosed", () => {
  beforeEach(() => {
    rpc.mockReset()
    stubReadsFetch()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("listas fechadas de leitura e escrita", () => {
    expect(INTERNAL_READ_RPCS).toContain("admin_list_tenants")
    expect(INTERNAL_READ_RPCS).toContain("admin_mrr_summary")
    expect(INTERNAL_READ_RPCS).not.toContain("admin_grant_super_admin")
    // Cutover RF-11: allowlist legada de escrita vazia; quem decide a lista
    // passa a ser o mapa HTTP (substituta nomeada, spec internal-writes-http).
    expect(INTERNAL_WRITE_RPCS).toEqual([])
    expect(INTERNAL_WRITE_RPCS).not.toContain("admin_grant_super_admin")
  })

  it("leitura allowlisted vai via HTTP v1 com args traduzidos, 0 .rpc", async () => {
    const row = {
      id: TENANT_ID, kind: "pj", cpf: null, cnpj: "123", razao_social: "Atlas", nome_fantasia: null,
      plan_id: "pro", subscription_status: "active", created_at: "2026-01-01T00:00:00Z", owner_user_id: OWNER_ID,
    }
    fetchMock.mockResolvedValue(json({ version: "v1", data: [row] }))
    const data = await readInternalRpc("admin_list_tenants", { p_limit: 20 })
    expect(data).toEqual([row])
    const [path] = fetchMock.mock.calls[0] as [string]
    expect(path.endsWith("/admin/reads/tenants?limit=20")).toBe(true)
    expect(rpc).not.toHaveBeenCalled()
  })

  it("nome fora da allowlist ⇒ erro de tipo e de runtime, sem chamar .rpc nem fetch", async () => {
    await expect(
      // @ts-expect-error nomes fora da allowlist de leitura não compilam
      readInternalRpc("admin_grant_super_admin"),
    ).rejects.toBeInstanceOf(InternalRpcNotAllowedError)

    await expect(
      writeInternalRpc("admin_grant_super_admin" as never),
    ).rejects.toBeInstanceOf(InternalRpcNotAllowedError)

    expect(rpc).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("leitura sem sessão legada resolve via HTTP (cutover RF-10)", async () => {
    getSession.mockResolvedValue({ data: { session: null } })
    fetchMock.mockResolvedValue(json({ version: "v1", data: 7 }))
    await expect(readInternalRpc("admin_count_tenants")).resolves.toBe(7)
    expect(rpc).not.toHaveBeenCalled()
  })

  it("escrita sem sessão legada resolve via HTTP v1 (cutover RF-11)", async () => {
    configureOperator(OPERATOR_WIRE)
    getSession.mockResolvedValue({ data: { session: null } })
    fetchMock.mockResolvedValue(json({ version: "v1", data: true }))
    await expect(writeInternalRpc("admin_cancel_invite", { p_target: OWNER_ID })).resolves.toBe(true)
    expect(rpc).not.toHaveBeenCalled()
    const [path] = fetchMock.mock.calls[0] as [string]
    expect(path.endsWith("/admin/writes/invite-cancellations")).toBe(true)
  })
})

describe("whenWriteRuns_thenItRequiresOperatorVerdict", () => {
  beforeEach(() => {
    rpc.mockReset()
    stubReadsFetch()
    useInternalOperator.getState().reset()
    setOperatorClock(() => 1_000)
    configureOperatorRuntime(null)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("veredito ≠ operator ⇒ throw, HTTP nunca é chamado, .rpc nunca é chamado", async () => {
    configureOperator(DENIED_WIRE)
    await expect(
      writeInternalRpc("admin_cancel_invite", { p_target: OWNER_ID }),
    ).rejects.toBeInstanceOf(InternalGateDeniedError)
    expect(rpc).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(useInternalOperator.getState().state).toBe("denied")
  })

  it("veredito operator ⇒ escrita vai ao HTTP v1 com corpo traduzido", async () => {
    configureOperator(OPERATOR_WIRE)
    const data = { outcome: "applied", reason: null, plan_slug: "pro", status: "active", invoice_id: null }
    fetchMock.mockResolvedValue(json({ version: "v1", data }))
    const result = await writeInternalRpc("admin_override_subscription", {
      p_tenant: TENANT_ID, p_plan: "pro", p_reason: "upgrade comercial",
    })
    expect(result).toEqual(data)
    expect(rpc).not.toHaveBeenCalled()
    const [path, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(path.endsWith(`/admin/writes/tenants/${TENANT_ID}/subscription-override`)).toBe(true)
    expect(JSON.parse(String(init.body))).toEqual({ plan: "pro", reason: "upgrade comercial" })
  })

  it("escrita sempre revalida, mesmo com cache quente", async () => {
    const verifySpy = configureOperator(OPERATOR_WIRE)
    fetchMock.mockImplementation(async () => json({ version: "v1", data: "onboarding-complete" }))

    await writeInternalRpc("admin_repair_tenant_onboarding", { p_tenant: TENANT_ID })
    await writeInternalRpc("admin_repair_tenant_onboarding", { p_tenant: TENANT_ID })
    expect(verifySpy).toHaveBeenCalledTimes(2)
    expect(rpc).not.toHaveBeenCalled()
  })
})

describe("whenRpcReturnsGateError_thenLabelIsMapped", () => {
  beforeEach(() => {
    rpc.mockReset()
    stubReadsFetch()
    useInternalOperator.getState().reset()
    configureOperatorRuntime(null)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("rótulos do banco mapeiam para estados", () => {
    expect(mapInternalGateError({ message: "first-access-password-change-required" })).toBe("first-access")
    expect(mapInternalGateError({ message: "mfa-required" })).toBe("mfa-required")
    expect(mapInternalGateError({ message: "operator-inactive" })).toBe("denied")
    expect(mapInternalGateError({ code: "42501" })).toBe("denied")
    expect(mapInternalGateError({ message: "duplicate key" })).toBeNull()
    expect(mapInternalGateError(null)).toBeNull()
  })

  it("leitura com rótulo de gate ⇒ erro tipado sem derrubar a sessão do operador", async () => {
    configureOperator(OPERATOR_WIRE)
    await useInternalOperator.getState().verify({ force: true })
    fetchMock.mockResolvedValue(json({ version: "v1", error: "operator-mfa-required" }, 403))
    const failure = await readInternalRpc("admin_count_tenants").catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(InternalGateDeniedError)
    expect((failure as InternalGateDeniedError).state).toBe("mfa-required")
    // O veredito do operador é do control-plane; erro de leitura não o derruba.
    expect(useInternalOperator.getState().state).toBe("operator")
    expect(rpc).not.toHaveBeenCalled()
  })

  it("erro de negócio nomeado sobe tipado, sem corpo cru", async () => {
    fetchMock.mockResolvedValue(
      json({ version: "v1", error: "tenant-sort-invalid", field: "sort" }, 400),
    )
    const failure = await readInternalRpc("admin_list_tenants").catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(InternalAdminReadError)
    expect(failure).toMatchObject({ code: "tenant-sort-invalid", status: 400, field: "sort" })
    expect(rpc).not.toHaveBeenCalled()
  })
})
