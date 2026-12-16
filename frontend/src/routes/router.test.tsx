// @vitest-environment happy-dom
import { describe, it, expect, beforeEach } from "vitest"
import { render, screen, cleanup, waitFor } from "@testing-library/react"
import { RouterProvider } from "react-router-dom"

import { createAppRouter } from "@/router"
import { useAuthStore } from "@/store/auth-store"
import "@/i18n"

describe("roteamento hash", () => {
  beforeEach(() => {
    cleanup()
    window.location.hash = ""
    useAuthStore.setState({ status: "idle", user: null, error: null, initialized: false })
  })

  it("renderiza LoginPage em /login", async () => {
    window.location.hash = "#/login"
    const r = createAppRouter()
    render(<RouterProvider router={r} />)
    await waitFor(() => {
      expect(screen.getByText(/entrar na sua conta/i)).toBeTruthy()
    })
  })

  it("renderiza app com sessão", { timeout: 20000 }, async () => {
    // AUTH-10: sessão agora vive em memória — o teste controla o store direto.
    useAuthStore.setState({
      status: "authenticated",
      initialized: true,
      user: { id: "u1", email: "a@b.com" },
      error: null,
      reLoginRequired: false,
    })
    window.location.hash = "#/"
    const r = createAppRouter()
    render(<RouterProvider router={r} />)
    await waitFor(
      () => {
        expect(screen.getAllByText(/Visão Geral/i).length).toBeGreaterThan(0)
      },
      { timeout: 10000 },
    )
  })

  it("redireciona para /login sem sessão", async () => {
    window.location.hash = "#/"
    const r = createAppRouter()
    render(<RouterProvider router={r} />)
    await waitFor(() => {
      expect(screen.getByText(/entrar na sua conta/i)).toBeTruthy()
    })
  })
})