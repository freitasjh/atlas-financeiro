// @vitest-environment happy-dom
import { afterEach, describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, cleanup, waitFor } from "@testing-library/react"
import { RouterProvider } from "react-router-dom"

const fetchMock = vi.hoisted(() => vi.fn())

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

describe("whenCategoriasDeepLinkLoads_thenValidRendersInvalid404s", () => {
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
    useCategoriesStore.setState({ categories: [], status: "idle", error: null })
    fetchMocks()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("deep-link válido /#/categorias com query renderiza a tela", { timeout: 20000 }, async () => {
    window.location.hash = "#/categorias?tipo=receitas"
    const router = createAppRouter()
    render(<RouterProvider router={router} />)

    await waitFor(
      () => {
        expect(screen.getByRole("heading", { level: 1, name: /categorias/i })).toBeTruthy()
      },
      { timeout: 10000 },
    )
  })

  it("deep-link inválido /#/categoria (typo) cai no 404", { timeout: 20000 }, async () => {
    window.location.hash = "#/categoria"
    const router = createAppRouter()
    render(<RouterProvider router={router} />)

    await waitFor(
      () => {
        expect(screen.getByRole("heading", { level: 1, name: "404" })).toBeTruthy()
      },
      { timeout: 10000 },
    )
  })
})
