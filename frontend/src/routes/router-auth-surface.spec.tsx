// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import { RouterProvider } from "react-router-dom"

const { getSession, getIntent } = vi.hoisted(() => ({ getSession: vi.fn(), getIntent: vi.fn() }))

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      getSession,
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
      setSession: vi.fn(),
      resetPasswordForEmail: vi.fn(),
      updateUser: vi.fn(),
    },
  },
}))

vi.mock("@/modules/auth/service/auth-flows.http", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/auth/service/auth-flows.http")>()
  return { ...actual, getPasswordIntent: getIntent }
})

import { setAuthIntentProof, clearAuthIntentProof, writeAuthIntentHint, clearAuthIntentHint } from "@/lib/auth-intent-session"
import { createAppRouter } from "@/router"
import { useAuthStore } from "@/store/auth-store"
import "@/i18n"

function grantSession() {
  useAuthStore.setState({
    status: "authenticated",
    initialized: true,
    user: { id: "user-1", email: null },
    error: null,
    reLoginRequired: false,
  })
}

function intent(origem: "convite" | "recuperacao") {
  getIntent.mockResolvedValue({ origem, estado: "ativo", expiraEm: "2026-12-06T00:15:00.000Z" })
  setAuthIntentProof({ intentId: "3f2504e0-4f89-41d3-9a0c-0305e82c3301", origem, token: "opaco" })
  writeAuthIntentHint(origem)
}

beforeEach(() => {
  cleanup()
  clearAuthIntentProof()
  clearAuthIntentHint()
  getSession.mockReset()
  getSession.mockResolvedValue({ data: { session: null }, error: null })
  getIntent.mockReset().mockResolvedValue(null)
  useAuthStore.setState({ status: "idle", user: null, error: null, initialized: false })
  window.location.hash = ""
  document.cookie = "pendingAuthIntent=; Path=/; Max-Age=0"
})

describe("superfície de auth pós invite-only", () => {
  it("register/signup renderizam o formulário público preservando a search", async () => {
    for (const route of ["#/register?plano=pro", "#/signup"]) {
      cleanup()
      window.location.hash = route
      render(<RouterProvider router={createAppRouter()} />)
      expect(await screen.findByRole("heading", { name: /crie sua conta/i })).toBeTruthy()
      expect(window.location.hash).toBe(route)
    }
  })

  it("definir-senha sem intenção ativa cai em link-expirado", async () => {
    window.location.hash = "#/definir-senha?origem=convite"
    render(<RouterProvider router={createAppRouter()} />)
    await waitFor(() => expect(window.location.hash).toBe("#/link-expirado?motivo=sem-sessao"))
    expect(await screen.findByRole("heading", { name: /você precisa de um link válido/i })).toBeTruthy()
  })

  it("intenção ativa de convite redireciona para definir-senha", async () => {
    grantSession()
    intent("convite")
    window.location.hash = "#/"
    render(<RouterProvider router={createAppRouter()} />)
    await waitFor(() => expect(window.location.hash).toBe("#/definir-senha?origem=convite"))
    expect(await screen.findByRole("heading", { name: /crie sua senha/i })).toBeTruthy()
  })

  it("intenção ativa de recuperação preserva a origem", async () => {
    grantSession()
    intent("recuperacao")
    window.location.hash = "#/"
    render(<RouterProvider router={createAppRouter()} />)
    await waitFor(() => expect(window.location.hash).toBe("#/definir-senha?origem=recuperacao"))
    expect(await screen.findByRole("heading", { name: /crie uma nova senha/i })).toBeTruthy()
  })

  it("sem intenção ativa no servidor renderiza o painel protegido", async () => {
    grantSession()
    window.location.hash = "#/"
    render(<RouterProvider router={createAppRouter()} />)
    expect(await screen.findAllByText(/Visão Geral/i, undefined, { timeout: 10000 })).toBeTruthy()
    expect(window.location.hash).toBe("#/")
  })

  it("rota pública de troca de senha é registrada fora de internal", async () => {
    grantSession()
    window.location.hash = "#/alterar-senha"
    render(<RouterProvider router={createAppRouter()} />)
    expect(await screen.findByRole("heading", { name: /alterar senha/i })).toBeTruthy()
  })
})
