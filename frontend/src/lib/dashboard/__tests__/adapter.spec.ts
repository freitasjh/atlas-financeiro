import { describe, expect, it } from "vitest"

import type { DashboardKpisResponse } from "@/contract/v1"
import {
  adaptDashboardKpis,
  seriesHasData,
} from "@/lib/dashboard/adapter"

const response: DashboardKpisResponse = {
  month: "2026-12-01",
  as_of: "2026-12-05",
  k1_liquidity_cents: 12509000,
  k2_realized_expense_cents: 340000,
  k3_realized_income_cents: 800000,
  k5_projected_balance_cents: 12700000,
  mtd_current: {
    from: "2026-12-01",
    to: "2026-12-05",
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
  topCategories: [{ categoryId: null, totalCents: 340000 }],
  hasAnyData: true,
}

describe("adapter v1 → tipos do domínio (sem editar agregadores puros)", () => {
  it("converte séries e tops agregados com toCents, sem K4 numérico", () => {
    const adapted = adaptDashboardKpis(response)

    expect(adapted.kpis.k1_liquidity_cents).toBe(12509000n)
    expect("k4_open_invoices_cents" in adapted.kpis).toBe(false)
    expect(adapted.kpis.mtd_previous.k3_realized_income_cents).toBe(750000n)
    expect(adapted.series).toHaveLength(12)
    expect(adapted.series[11]).toEqual({
      month: "2026-12",
      income_cents: 800000n,
      expense_cents: 340000n,
    })
    expect(adapted.topCategories).toEqual([
      { category_id: null, total_cents: 340000n },
    ])
    expect(adapted.values.openInvoicesCents).toBeNull()
  })

  it("hasAnyData vem do backend; seriesHasData só com pontos não nulos", () => {
    const adapted = adaptDashboardKpis({
      ...response,
      monthlySeries: response.monthlySeries.map((point) => ({
        ...point,
        incomeCents: 0,
        expenseCents: 0,
      })),
      hasAnyData: false,
      topCategories: [],
    })

    expect(adapted.hasAnyData).toBe(false)
    expect(seriesHasData(adapted.series)).toBe(false)
    expect(adapted.topCategories).toEqual([])
  })

  it("toCents rejeita nulo sem fabricar zero", () => {
    expect(() =>
      adaptDashboardKpis({
        ...response,
        k1_liquidity_cents: null as unknown as number,
      }),
    ).toThrow(/k1_liquidity_cents/)
  })
})
