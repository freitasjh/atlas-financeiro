import type { DashboardKpisResponse, MtdWindow as V1MtdWindow } from '@/contract/v1'

import type { MonthlySeriesPoint } from './series'
import type { TopCategory } from './top-categories'
import type { DashboardKpis, DashboardKpiValues } from './types'
import { toCents } from './types'

function mtdWindow(raw: V1MtdWindow, field: string) {
  return {
    from: raw.from,
    to: raw.to,
    k2_realized_expense_cents: toCents(raw.k2_realized_expense_cents, `${field}.k2`),
    k3_realized_income_cents: toCents(raw.k3_realized_income_cents, `${field}.k3`),
  }
}

/** Séries/tops vêm agregados do backend (SPEC §5.2); só convertemos cêntimos. */
export function seriesHasData(series: readonly MonthlySeriesPoint[]): boolean {
  return series.some((point) => point.income_cents !== 0n || point.expense_cents !== 0n)
}

export function adaptDashboardKpis(data: DashboardKpisResponse): {
  kpis: DashboardKpis
  values: DashboardKpiValues
  series: MonthlySeriesPoint[]
  topCategories: TopCategory[]
  hasAnyData: boolean
  seriesHasData: boolean
} {
  const kpis: DashboardKpis = {
    month: data.month,
    as_of: data.as_of,
    k1_liquidity_cents: toCents(data.k1_liquidity_cents, 'k1_liquidity_cents'),
    k2_realized_expense_cents: toCents(data.k2_realized_expense_cents, 'k2_realized_expense_cents'),
    k3_realized_income_cents: toCents(data.k3_realized_income_cents, 'k3_realized_income_cents'),
    k5_projected_balance_cents: toCents(data.k5_projected_balance_cents, 'k5_projected_balance_cents'),
    mtd_current: mtdWindow(data.mtd_current, 'mtd_current'),
    mtd_previous: mtdWindow(data.mtd_previous, 'mtd_previous'),
  }
  const series: MonthlySeriesPoint[] = data.monthlySeries.map((point) => ({
    month: point.month,
    income_cents: toCents(point.incomeCents, 'monthlySeries.incomeCents'),
    expense_cents: toCents(point.expenseCents, 'monthlySeries.expenseCents'),
  }))
  const topCategories: TopCategory[] = data.topCategories.map((item) => ({
    category_id: item.categoryId,
    total_cents: toCents(item.totalCents, 'topCategories.totalCents'),
  }))

  return {
    kpis,
    values: {
      liquidityCents: kpis.k1_liquidity_cents,
      realizedExpenseCents: kpis.k2_realized_expense_cents,
      realizedIncomeCents: kpis.k3_realized_income_cents,
      // Sem origem de faturas no recorte Nest: ausência, nunca zero fabricado.
      openInvoicesCents: null,
      projectedBalanceCents: kpis.k5_projected_balance_cents,
      previousExpenseCents: kpis.mtd_previous.k2_realized_expense_cents,
      previousIncomeCents: kpis.mtd_previous.k3_realized_income_cents,
    },
    series,
    topCategories,
    hasAnyData: data.hasAnyData,
    seriesHasData: seriesHasData(series),
  }
}
