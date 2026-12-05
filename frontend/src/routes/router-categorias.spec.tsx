// @vitest-environment happy-dom
import { afterEach, describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, cleanup, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { RouterProvider } from "react-router-dom"

// DEBT-SUPABASE (inventário): o mock de auth permanece; categorias agora vêm
// da fachada HTTP via fetchWithAuth, com envelope v1.
const { getSession } = vi.hoisted(() => ({
  getSession: vi.fn(),
}))

const getUserMock = vi.hoisted(() => vi.fn())
const fetchMock = vi.hoisted(() => vi.fn())

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      getSession,
      getUser: getUserMock,
      onAuthStateChange: vi.fn(() => ({
        data: { subscription: { unsubscribe: vi.fn() } },
      })),
    },
    from: vi.fn(),
  },
}))

import "@/i18n"
import { createAppRouter } from "@/router"
import { useAuthStore } from "@/store/auth-store"
import { useCategoriesStore } from "@/modules/categories/store/categories.store"

function json(body: unknown, status = 200) {
  return { status, ok: status >= 200 && status < 300, json: async () => body }
}

function fetchMocks() {
  fetchMock.mockReset()
  fetchMock.mockImplementation(async (input: unknown, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? "GET"
    if (/\/categories\/[^/]+\/usage$/.test(url) && method === "GET") {
      return json({ version: "v1", data: { usageCount: 0 } })
    }
    if (/\/categories(?:\?|$)/.test(url) && method === "GET") {
      return json({ version: "v1", data: [] })
    }
    if (/\/auth\/me$/.test(url)) {
      return json({ version: "v1", data: { id: "u1", email: "a@b.com", role: "admin" } })
    }
    return json({ version: "v1", data: [] })
  })
}

describe("whenCategoriasRouteLoads_thenCategoriesScreenRenders", () => {
  beforeEach(() => {
    getSession.mockReset()
    getUserMock.mockReset()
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
    useCategoriesStore.setState({ categories: [], status: "idle", error: null })
    getSession.mockResolvedValue({
      data: { session: { user: { id: "u1", email: "a@b.com" } } },
    })
    fetchMocks()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("navegação direta em /#/categorias renderiza a tela com handle title", { timeout: 20000 }, async () => {
    window.location.hash = "#/categorias"
    const router = createAppRouter()
    render(<RouterProvider router={router} />)

    await waitFor(
      () => {
        expect(window.location.hash).toBe("#/categorias")
        expect(screen.getByRole("heading", { level: 1, name: /categorias/i })).toBeTruthy()
      },
      { timeout: 10000 },
    )

    // Empty global honesto (sem seed demo) e leitura via GET /categories.
    await waitFor(
      () => {
        expect(screen.getByText(/nenhuma categoria ainda/i)).toBeTruthy()
        expect(fetchMock.mock.calls.some((c) => /\/categories$/.test(String(c[0])))).toBe(true)
      },
      { timeout: 10000 },
    )
  })

  it("sidebar tem item Categorias que navega para /#/categorias", { timeout: 20000 }, async () => {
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

    await user.click(screen.getByRole("link", { name: /^categorias$/i }))

    await waitFor(
      () => {
        expect(window.location.hash).toBe("#/categorias")
      },
      { timeout: 10000 },
    )
  })
})
