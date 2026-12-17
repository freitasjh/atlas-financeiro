// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { act, cleanup, render, screen } from "@testing-library/react"
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom"

import "@/i18n"
import { RequireSession } from "@/routes/guards"
import { useAuthStore } from "@/store/auth-store"

// RF-01: papel do guard vem só de `user.role` (`/auth/me` no store). Nenhuma
// consulta assíncrona, nenhum estado de papel reaproveitável entre contas.

function Tenant() {
  return <div data-testid="tenant" />
}

function Internal() {
  const navigate = useNavigate()
  return (
    <div>
      <div data-testid="internal" />
      <button type="button" onClick={() => navigate("/")}>
        voltar
      </button>
    </div>
  )
}

function renderGuard() {
  return render(
    <MemoryRouter initialEntries={["/"]}>
      <Routes>
        <Route path="/internal" element={<Internal />} />
        <Route path="/login" element={<div data-testid="login" />} />
        <Route
          path="*"
          element={
            <RequireSession>
              <Tenant />
            </RequireSession>
          }
        />
      </Routes>
    </MemoryRouter>,
  )
}

function signIn(user: { id: string; email: string | null; role?: string | null }): void {
  act(() => {
    useAuthStore.setState({ status: "authenticated", initialized: true, user, error: null })
  })
}

describe("RequireSession — decisão de papel por /auth/me", () => {
  beforeEach(() => {
    cleanup()
    document.cookie = "pendingAuthIntent=; Max-Age=0; Path=/"
    useAuthStore.setState({ status: "loading", initialized: false, user: null, error: null })
  })

  afterEach(() => {
    cleanup()
  })

  it("super_admin redireciona para /internal", () => {
    renderGuard()
    signIn({ id: "admin-1", email: "admin@esticagrana.com", role: "super_admin" })
    expect(screen.getByTestId("internal")).toBeTruthy()
    expect(screen.queryByTestId("tenant")).toBeNull()
  })

  it("user fica no tenant", () => {
    renderGuard()
    signIn({ id: "demo-1", email: "demo@esticagrana.com", role: "user" })
    expect(screen.getByTestId("tenant")).toBeTruthy()
    expect(screen.queryByTestId("internal")).toBeNull()
  })

  it("admin fica no tenant", () => {
    renderGuard()
    signIn({ id: "op-1", email: "op@esticagrana.com", role: "admin" })
    expect(screen.getByTestId("tenant")).toBeTruthy()
    expect(screen.queryByTestId("internal")).toBeNull()
  })

  it("papel ausente fica no tenant, sem skeleton e sem abrir /internal", () => {
    renderGuard()
    signIn({ id: "sem-papel", email: null })
    expect(screen.getByTestId("tenant")).toBeTruthy()
    expect(screen.queryByTestId("internal")).toBeNull()
    expect(screen.queryByRole("status")).toBeNull()
  })

  it("troca A -> B -> C na mesma aba nunca reaproveita o papel anterior", () => {
    renderGuard()

    // A: super_admin vai ao control plane.
    signIn({ id: "conta-a", email: null, role: "super_admin" })
    expect(screen.getByTestId("internal")).toBeTruthy()

    // B: user volta ao tenant sem herdar o redirect de A.
    signIn({ id: "conta-b", email: null, role: "user" })
    act(() => screen.getByRole("button", { name: "voltar" }).click())
    expect(screen.getByTestId("tenant")).toBeTruthy()
    expect(screen.queryByTestId("internal")).toBeNull()

    // C: papel ausente continua no tenant (nunca herda super_admin de A).
    signIn({ id: "conta-c", email: null, role: null })
    expect(screen.getByTestId("tenant")).toBeTruthy()
    expect(screen.queryByTestId("internal")).toBeNull()

    // A de novo: papel atual manda, sem cache da conta anterior.
    signIn({ id: "conta-a", email: null, role: "super_admin" })
    expect(screen.getByTestId("internal")).toBeTruthy()
  })
})
