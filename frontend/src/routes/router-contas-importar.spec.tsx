// @vitest-environment happy-dom
// P1.1 — rota filha contas/importar: deep-link renderiza ImportOfxPage
// (activeView accounts, breadcrumb, voltar) sem quebrar o shell.
import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, cleanup, waitFor } from "@testing-library/react"
import { RouterProvider } from "react-router-dom"

const fetchMock = vi.hoisted(() => vi.fn())

import "@/i18n"
import { createAppRouter } from "@/router"
import { useAuthStore } from "@/store/auth-store"

describe("whenImportRouteOpened_thenImportOfxPageRenders", () => {
  beforeEach(() => {
    fetchMock.mockReset()
    fetchMock.mockResolvedValue({
      status: 200,
      ok: true,
      json: async () => ({
        version: "v1",
        data: [
          {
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
          },
        ],
      }),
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

  it("deep-link direto em /#/contas/importar abre a página (estado vazio, sem quebra)", { timeout: 20000 }, async () => {
    window.location.hash = "#/contas/importar?conta=acc-1"
    const router = createAppRouter()
    render(<RouterProvider router={router} />)

    await waitFor(
      () => {
        expect(window.location.hash).toContain("#/contas/importar")
        expect(screen.getAllByText(/importar extrato ofx/i).length).toBeGreaterThan(0)
      },
      { timeout: 10000 },
    )

    // Etapa 1 visível: dropzone + voltar para /contas
    await waitFor(
      () => {
        expect(screen.getByText(/arraste seu arquivo/i)).toBeTruthy()
        expect(screen.getByRole("link", { name: /voltar/i }).getAttribute("href")).toBe("#/contas")
      },
      { timeout: 10000 },
    )
  })
})
