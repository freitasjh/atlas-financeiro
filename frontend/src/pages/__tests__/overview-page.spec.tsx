// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { I18nextProvider } from "react-i18next"

const { getDashboardKpis } = vi.hoisted(() => ({ getDashboardKpis: vi.fn() }))
vi.mock("@/modules/dashboard/service/dashboard.http", () => ({ getDashboardKpis }))

import i18n from "@/i18n"
import { OverviewPage } from "@/pages/OverviewPage"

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
        incomeCents: index === 11 ? 800000 : 0,
        expenseCents: index === 11 ? 340000 : 0,
      })),
      topCategories: [{ categoryId: "cat-a", totalCents: 340000 }],
      hasAnyData: true,
      ...overrides,
    },
  }
}

function mockEnvelope(options: { hasAnyData?: boolean; emptySeries?: boolean } = {}) {
  const data = envelope(options.emptySeries
    ? { monthlySeries: envelope().data.monthlySeries.map((p) => ({ ...p, incomeCents: 0, expenseCents: 0 })), topCategories: [] }
    : {})
  data.data.hasAnyData = options.hasAnyData ?? true
  getDashboardKpis.mockResolvedValue(data.data)
}

function renderPage() {
  return render(
    <I18nextProvider i18n={i18n}>
      <OverviewPage />
    </I18nextProvider>,
  )
}

beforeEach(async () => {
  await i18n.changeLanguage("pt-BR")
  getDashboardKpis.mockReset()
  mockEnvelope()
})

afterEach(() => cleanup())

describe("rota / com KPIs do Nest (0 Supabase)", () => {
  it("sem mocks/DataTable na rota e sem chamada direta a Supabase/agregadores", () => {
    const source = readFileSync(join(__dirname, "..", "OverviewPage.tsx"), "utf8")
    for (const forbidden of [
      "data.json", "<DataTable", "R$ 1,25M", "Novos clientes", "MRR", "NRR",
      "supabase", "buildMonthlySeries", "buildTopCategories", "pageSize", "Authorization",
    ]) {
      expect(source, `residual: ${forbidden}`).not.toContain(forbidden)
    }
  })

  it("KPIs vêm do client v1, sem parâmetros na rota", async () => {
    const { container } = renderPage()
    expect(await screen.findByText("R$ 125.090,00")).toBeTruthy()
    expect(container.textContent).not.toContain("R$ 1,25M")
    expect(getDashboardKpis).toHaveBeenCalledTimes(1)
    expect(getDashboardKpis).toHaveBeenCalledWith()
  })

  it("grid de 5 colunas com G1 em xl:col-span-7 e G2 em xl:col-span-5", async () => {
    const { container } = renderPage()
    await screen.findByText("R$ 125.090,00")

    const kpiGrid = container.querySelector('[data-slot="kpi-grid"]')
    expect(kpiGrid?.className).toContain("grid-cols-1")
    expect(kpiGrid?.className).toContain("sm:grid-cols-2")
    expect(kpiGrid?.className).toContain("lg:grid-cols-5")

    const chartGrid = container.querySelector('[data-slot="chart-grid"]')
    expect(chartGrid?.className).toContain("xl:grid-cols-12")
    expect(container.querySelector('[data-slot="curve-panel"]')?.className).toContain("xl:col-span-7")
    expect(container.querySelector('[data-slot="top-panel"]')?.className).toContain("xl:col-span-5")
  })

  it("Δ apenas em K2/K3; K1/K4/K5 sem badge", async () => {
    renderPage()
    await screen.findByText("R$ 125.090,00")
    expect(screen.getAllByTestId("kpi-delta-chip")).toHaveLength(2)
    for (const label of [
      i18n.t("dashboard.liquidity"),
      i18n.t("dashboard.openInvoices"),
      i18n.t("dashboard.projectedBalance"),
    ]) {
      const card = screen.getByText(label).closest('[data-slot="kpi-card"]') as HTMLElement
      expect(card.querySelector('[data-slot="kpi-delta"]')).toBeNull()
    }
  })

  it("K4 ausente no contrato: card mostra o travessão i18n, nunca moeda", async () => {
    renderPage()
    await screen.findByText("R$ 125.090,00")
    const card = screen.getByText(i18n.t("dashboard.openInvoices"))
      .closest('[data-kpi="invoices"]') as HTMLElement
    expect(card.textContent).toContain(i18n.t("dashboard.k4Unavailable"))
    expect(card.textContent).not.toContain("R$")
  })

  it("com mtd_previous zerado não exibe badge de tendência", async () => {
    mockEnvelope()
    getDashboardKpis.mockResolvedValue(envelope({
      mtd_previous: {
        from: "2026-11-01",
        to: "2026-11-05",
        k2_realized_expense_cents: 0,
        k3_realized_income_cents: 0,
      },
    }).data)
    renderPage()
    await screen.findByText("R$ 125.090,00")
    expect(screen.queryByTestId("kpi-delta-chip")).toBeNull()
  })

  it("carregamento mostra skeleton com altura reservada", () => {
    let resolve: (value: unknown) => void = () => undefined
    getDashboardKpis.mockReturnValue(new Promise((done) => (resolve = done)))
    const { container } = renderPage()

    const grid = container.querySelector('[data-slot="kpi-grid"]')
    expect(grid?.getAttribute("aria-busy")).toBe("true")
    expect(container.querySelector(".min-h-36")?.className).toContain("motion-reduce:animate-none")

    resolve(envelope().data)
  })

  it("503 fail-closed mostra alerta + retry funcional, sem corpo cru", async () => {
    getDashboardKpis.mockRejectedValueOnce(new Error("dashboard-kpis-unavailable"))
    const { container } = renderPage()

    const message = await screen.findByText(i18n.t("dashboard.loadError"))
    expect(message).toBeTruthy()
    expect(container.textContent).not.toContain("dashboard-kpis-unavailable")
    const retry = screen.getByRole("button", { name: i18n.t("dashboard.retry") })
    expect(retry.className).toMatch(/min-h-11/)
    fireEvent.click(retry)
    await screen.findByText("R$ 125.090,00")
    expect(getDashboardKpis).toHaveBeenCalledTimes(2)
  })

  it("empty decidido por hasAnyData=false do backend", async () => {
    mockEnvelope({ hasAnyData: false, emptySeries: true })
    renderPage()

    expect(await screen.findByText(i18n.t("dashboard.emptyPremium"))).toBeTruthy()
    expect(screen.queryByText(i18n.t("dashboard.curveEmpty"))).toBeNull()
    expect(screen.queryByText(i18n.t("dashboard.topEmpty"))).toBeNull()
  })

  it("hasAnyData=true com séries zeradas mantém cards e mostra vazios locais", async () => {
    const zeros = envelope().data.monthlySeries.map((point) => ({
      ...point,
      incomeCents: 0,
      expenseCents: 0,
    }))
    getDashboardKpis.mockResolvedValue(envelope({
      k1_liquidity_cents: 0,
      k2_realized_expense_cents: 0,
      monthlySeries: zeros,
      topCategories: [],
    }).data)
    renderPage()

    await screen.findAllByText("R$ 0,00")
    expect(screen.queryByText(i18n.t("dashboard.emptyPremium"))).toBeNull()
    expect(screen.getByText(i18n.t("dashboard.curveEmpty"))).toBeTruthy()
    expect(screen.getByText(i18n.t("dashboard.topEmpty"))).toBeTruthy()
  })
})
