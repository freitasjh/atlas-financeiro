// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest"

const { fetchWithAuth } = vi.hoisted(() => ({ fetchWithAuth: vi.fn() }))
vi.mock("@/session/session", () => ({ fetchWithAuth }))

import {
  DashboardFieldError,
  getDashboardKpis,
} from "@/modules/dashboard/service/dashboard.http"

const MONTH = "2026-12"
const DAY = "2026-12-05"

function envelope(overrides: Record<string, unknown> = {}) {
  return {
    version: "v1",
    data: {
      month: `${MONTH}-01`,
      as_of: DAY,
      k1_liquidity_cents: 12509000,
      k2_realized_expense_cents: 340000,
      k3_realized_income_cents: 800000,
      k5_projected_balance_cents: 12700000,
      mtd_current: {
        from: `${MONTH}-01`,
        to: DAY,
        k2_realized_expense_cents: 340000,
        k3_realized_income_cents: 800000,
      },
      mtd_previous: {
        from: "2026-11-01",
        to: "2026-11-05",
        k2_realized_expense_cents: 310000,
        k3_realized_income_cents: 750000,
      },
      monthlySeries: Array.from({ length: 12 }, (_, index) => ({
        month: `2026-${String(index + 1).padStart(2, "0")}`,
        incomeCents: 0,
        expenseCents: 0,
      })),
      topCategories: [],
      hasAnyData: true,
      ...overrides,
    },
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  })
}

beforeEach(() => {
  fetchWithAuth.mockReset()
})

describe("GET /dashboard/kpis — client v1", () => {
  it("usa fetchWithAuth sem Authorization manual e valida o envelope v1", async () => {
    const body = envelope()
    fetchWithAuth.mockResolvedValue(json(body))
    const data = await getDashboardKpis()

    expect(fetchWithAuth).toHaveBeenCalledTimes(1)
    const [url, init] = fetchWithAuth.mock.calls[0] as [string, RequestInit]
    expect(url).toMatch(/\/dashboard\/kpis$/)
    expect(init.method).toBe("GET")
    expect(JSON.stringify(init.headers ?? {})).not.toContain("Authorization")
    expect(data).toEqual(body.data)
  })

  it("rejeita envelope com chave de fatura ou campo de dono", async () => {
    const invoiceKey = "k4_open" + "_invoices_cents"
    for (const extra of [
      { [invoiceKey]: 1 },
      { user_id: "uuid" },
      { sub: "uuid" },
      { tenant_id: "uuid" },
    ]) {
      fetchWithAuth.mockResolvedValueOnce(json(envelope({ ...extra })))
      await expect(getDashboardKpis()).rejects.toThrow()
    }
  })

  it("401 vira login-required sem corpo cru; 404 e 503 são rótulos fixos", async () => {
    fetchWithAuth.mockResolvedValueOnce(json({ message: "token secreto" }, 401))
    await expect(getDashboardKpis()).rejects.toThrow("login-required")

    fetchWithAuth.mockResolvedValueOnce(json({ message: "uuid do dono" }, 404))
    await expect(getDashboardKpis()).rejects.toThrow("dashboard-not-found")

    fetchWithAuth.mockResolvedValueOnce(json({ message: "sql vazou" }, 503))
    await expect(getDashboardKpis()).rejects.toThrow("dashboard-kpis-unavailable")
  })

  it("400 nomeia o campo do fieldErrorEnvelope sem ecoar a mensagem", async () => {
    fetchWithAuth.mockResolvedValueOnce(
      json({ version: "v1", field: "month", message: "segredo interno" }, 400),
    )
    const error = await getDashboardKpis().catch((value: unknown) => value)
    expect(error).toBeInstanceOf(DashboardFieldError)
    expect((error as DashboardFieldError).field).toBe("month")
    expect(String(error)).not.toContain("segredo")
  })

  it("400 sem envelope e status não mapeado não devolvem corpo cru", async () => {
    fetchWithAuth.mockResolvedValueOnce(json({ detail: "segredo" }, 400))
    await expect(getDashboardKpis()).rejects.toThrow("invalid-field")

    fetchWithAuth.mockResolvedValueOnce(json({ detail: "segredo" }, 500))
    await expect(getDashboardKpis()).rejects.toThrow("dashboard-failed:500")
  })
})
