import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"

import { ChartAreaInteractive } from "@/components/shadcn/dashboard/chart-area-interactive"
import { SectionCards } from "@/components/shadcn/dashboard/section-cards"
import { Button } from "@/components/shadcn/ui/button"
import { PageHeader } from "@/components/ui/PageHeader"
import { adaptDashboardKpis } from "@/lib/dashboard/adapter"
import type { MonthlySeriesPoint } from "@/lib/dashboard/series"
import type { TopCategory } from "@/lib/dashboard/top-categories"
import type { DashboardKpiValues } from "@/lib/dashboard/types"
import { getDashboardKpis } from "@/modules/dashboard/service/dashboard.http"

type DashboardView = {
  values: DashboardKpiValues
  series: MonthlySeriesPoint[]
  topCategories: TopCategory[]
  hasAnyData: boolean
  seriesHasData: boolean
}

/**
 * Rota "/" — `GET /dashboard/kpis` no Nest (1 round-trip). Séries e tops já
 * chegam agregados; nenhuma consulta Supabase nem agregação local aqui.
 */
export function OverviewPage() {
  const { t } = useTranslation()
  const [attempt, setAttempt] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [view, setView] = useState<DashboardView | null>(null)

  useEffect(() => {
    let active = true

    async function load() {
      setLoading(true)
      setError(false)
      try {
        const data = await getDashboardKpis()
        const next = adaptDashboardKpis(data)
        if (!active) return
        setView({
          values: next.values,
          series: next.series,
          topCategories: next.topCategories,
          hasAnyData: next.hasAnyData,
          seriesHasData: next.seriesHasData,
        })
      } catch {
        if (!active) return
        setView(null)
        setError(true)
      } finally {
        if (active) setLoading(false)
      }
    }

    void load()
    return () => {
      active = false
    }
  }, [attempt])

  const retry = () => setAttempt((value) => value + 1)

  return (
    <>
      <PageHeader title={t("dashboard.title")} subtitle={t("dashboard.subtitle")} />

      {loading ? (
        <>
          <SectionCards kpis={null} loading />
          <ChartAreaInteractive loading />
        </>
      ) : error ? (
        <div role="alert" className="px-4 pb-6 lg:px-6">
          <div className="flex min-h-36 flex-col items-start justify-center gap-3 rounded-[var(--radius)] border border-border/60 bg-card p-6">
            <p className="text-sm text-muted-foreground">{t("dashboard.loadError")}</p>
            <Button type="button" onClick={retry} className="min-h-11 px-4">
              {t("dashboard.retry")}
            </Button>
          </div>
        </div>
      ) : !view || !view.hasAnyData ? (
        <div role="status" data-slot="dashboard-empty" className="px-4 pb-6 lg:px-6">
          <div className="flex min-h-36 items-center rounded-[var(--radius)] border border-border/60 bg-card p-6 text-sm text-muted-foreground">
            {t("dashboard.emptyPremium")}
          </div>
        </div>
      ) : (
        <>
          <SectionCards kpis={view.values} />
          <ChartAreaInteractive
            series={view.series}
            topCategories={view.topCategories}
            hasAnyData
            seriesHasData={view.seriesHasData}
            topHasData={view.topCategories.length > 0}
          />
        </>
      )}
    </>
  )
}

export default OverviewPage
