// @vitest-environment happy-dom
// O2.1 — TDD: rota /orcamentos (handle title i18n) + item Orçamentos na sidebar.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { render, screen, cleanup, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { RouterProvider } from "react-router-dom"

const fetchMock = vi.hoisted(() => vi.fn())

import "@/i18n"
import { createAppRouter } from "@/router"
import { useAuthStore } from "@/store/auth-store"
import { useBudgetsStore } from "@/modules/budgets/store/budgets.store"
import { useCategoriesStore } from "@/modules/categories/store/categories.store"

// budgets/categories já vêm da borda Nest: envelopes v1 vazios, sem 401.
function json(body: unknown, status = 200) {
  return { status, ok: status >= 200 && status < 300, json: async () => body }
}

function fetchMocks() {
  fetchMock.mockReset()
  fetchMock.mockImplementation(async (input: unknown) => {
    const url = String(input)
    if (/\/budgets(?:\?|$)/.test(url)) return json({ version: "v1", data: [] })
    if (/\/categories(?:\?|$)/.test(url)) return json({ version: "v1", data: [] })
    return json({ version: "v1", data: [] })
  })
}

describe("whenOrcamentosRouteLoads_thenBudgetsScreenRenders", () => {
  beforeEach(() => {
    cleanup()
    window.location.hash = ""
    vi.stubGlobal("fetch", fetchMock)
    useAuthStore.setState({
      status: "authenticated",
      initialized: true,
      user: { id: "u1", email: "a@b.com" },
      error: null,
      reLoginRequired: false,
    })
    useBudgetsStore.setState({ budgets: [], spending: new Map(), status: "idle", error: null, month: "" })
    useCategoriesStore.setState({ categories: [], status: "idle", error: null })
    fetchMocks()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("navegação direta em /#/orcamentos renderiza a tela com handle title", { timeout: 20000 }, async () => {
    window.location.hash = "#/orcamentos"
    const router = createAppRouter()
    render(<RouterProvider router={router} />)

    await waitFor(
      () => {
        expect(window.location.hash).toBe("#/orcamentos")
        expect(screen.getByRole("heading", { level: 1, name: /orçamentos/i })).toBeTruthy()
      },
      { timeout: 10000 },
    )

    // Empty global honesto (sem seed demo).
    await waitFor(
      () => {
        expect(screen.getByText(/nenhum teto ainda/i)).toBeTruthy()
      },
      { timeout: 10000 },
    )
  })

  it("sidebar tem item Orçamentos que navega para /#/orcamentos", { timeout: 20000 }, async () => {
    const user = userEvent.setup()
    window.location.hash = "#/"
    const router = createAppRouter()
    render(<RouterProvider router={router} />)

    await waitFor(
      () => {
        expect(screen.getAllByText(/visão geral/i).length).toBeGreaterThan(0)
      },
      { timeout: 10000 },
    )

    await user.click(screen.getByRole("link", { name: /^orçamentos$/i }))

    await waitFor(
      () => {
        expect(window.location.hash).toBe("#/orcamentos")
      },
      { timeout: 10000 },
    )
  })
})
