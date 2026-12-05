// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { beforeEach, describe, expect, it } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import { I18nextProvider } from "react-i18next"

import i18n from "@/i18n"
import type { DashboardKpiValues } from "@/lib/dashboard/types"
import { SectionCards } from "@/components/shadcn/dashboard/section-cards"
import { K4Unavailable } from "@/components/shadcn/dashboard/section-cards.stories"

const values: DashboardKpiValues = {
  liquidityCents: 12509000n,
  realizedExpenseCents: 340000n,
  realizedIncomeCents: 800000n,
  openInvoicesCents: null,
  projectedBalanceCents: 12700000n,
  previousExpenseCents: 310000n,
  previousIncomeCents: 750000n,
}

beforeEach(async () => {
  await i18n.changeLanguage("pt-BR")
})

describe("SectionCards — K4 ausente", () => {
  it("story explícita K4Unavailable usa null (nunca 50000n)", () => {
    const source = readFileSync(
      join(__dirname, "..", "section-cards.stories.tsx"),
      "utf8",
    )
    expect(source).toContain("openInvoicesCents: null")
    expect(source).not.toContain("openInvoicesCents: 50000n")
    expect(source).toMatch(/export const K4Unavailable/)
    expect(K4Unavailable).toBeTruthy()
  })

  it("card de faturas mostra o travessão i18n e nenhuma moeda", () => {
    const { container } = render(
      <I18nextProvider i18n={i18n}>
        <SectionCards kpis={values} />
      </I18nextProvider>,
    )
    const card = screen.getByText(i18n.t("dashboard.openInvoices"))
      .closest('[data-kpi="invoices"]') as HTMLElement
    expect(card.textContent).toContain(i18n.t("dashboard.k4Unavailable"))
    expect(card.textContent).not.toContain("R$")
    expect(container.querySelectorAll('[data-slot="kpi-card"]')).toHaveLength(5)
    cleanup()
  })
})
