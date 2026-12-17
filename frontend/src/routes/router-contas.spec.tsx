// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, cleanup, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { RouterProvider } from "react-router-dom"

const accountRow = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Conta corrente",
  type: "checking",
  initialBalanceCents: 100000,
  currentBalanceCents: 100000,
  color: null,
  institution: null,
  agency: null,
  accountNumber: null,
  accountDigit: null,
  isDefault: false,
  connectionStatus: "manual",
}

const fetchMock = vi.hoisted(() => vi.fn())


import "@/i18n"
import { createAppRouter } from "@/router"
import { useAuthStore } from "@/store/auth-store"

describe("whenContasClicked_thenHashRouteShowsBankAccountsView", () => {
  beforeEach(() => {
    fetchMock.mockReset()
    fetchMock.mockResolvedValue({
      status: 200,
      ok: true,
      json: async () => ({ version: "v1", data: [accountRow] }),
    } as Response)
    vi.stubGlobal("fetch", fetchMock)
    cleanup()
    window.location.hash = ""
    useAuthStore.setState({
      status: "authenticated",
      initialized: true,
      user: { id: "u1", email: "a@b.com" },
      error: null,
      reLoginRequired: false,
    })
  })

  it("clicar em Contas no menu navega para /#/contas e renderiza BankAccountsView", { timeout: 20000 }, async () => {
    const user = userEvent.setup()
    window.location.hash = "#/"
    const router = createAppRouter()
    render(<RouterProvider router={router} />)

    // Overview carregada antes do clique
    await waitFor(
      () => {
        expect(screen.getAllByText(/visão geral/i).length).toBeGreaterThan(0)
      },
      { timeout: 10000 },
    )

    await user.click(screen.getByRole("link", { name: /^contas$/i }))

    await waitFor(
      () => {
        expect(window.location.hash).toBe("#/contas")
      },
      { timeout: 10000 },
    )

    // Conteúdo de BankAccountsView (não só o título da página)
    await waitFor(
      () => {
        expect(screen.getAllByText(/extrato & conciliação/i).length).toBeGreaterThan(0)
      },
      { timeout: 10000 },
    )
  })

  it("navegação direta em /#/contas renderiza BankAccountsView", { timeout: 20000 }, async () => {
    window.location.hash = "#/contas"
    const router = createAppRouter()
    render(<RouterProvider router={router} />)

    await waitFor(
      () => {
        expect(window.location.hash).toBe("#/contas")
        expect(screen.getAllByText(/extrato & conciliação/i).length).toBeGreaterThan(0)
      },
      { timeout: 10000 },
    )
  })
})
