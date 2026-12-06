// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter, Route, Routes } from "react-router-dom"
import { I18nextProvider } from "react-i18next"

// RF-06 — tela de definição de senha sem sessão Supabase: intenção no servo-
// dor + prova em memória + POST atômico na borda Nest.
const mocks = vi.hoisted(() => ({
  getIntent: vi.fn(),
  setPassword: vi.fn(),
  toastSuccess: vi.fn(),
}))

vi.mock("@/modules/auth/service/auth-flows.http", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/auth/service/auth-flows.http")>()
  return {
    ...actual,
    getPasswordIntent: mocks.getIntent,
    postPasswordSet: mocks.setPassword,
  }
})
vi.mock("sonner", () => ({ toast: { success: mocks.toastSuccess } }))

import i18n from "@/i18n"
import { clearAuthIntentProof, setAuthIntentProof } from "@/lib/auth-intent-session"
import { SetPasswordPage } from "@/pages/SetPasswordPage"
import { useInternalOperator } from "@/internal/guard/use-internal-operator"

const INTENT_ID = "3f2504e0-4f89-41d3-9a0c-0305e82c3301"
const PASSWORD = "senha-com-espaco-e-unicode-é"

function renderAt(path: string) {
  return render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/definir-senha" element={<SetPasswordPage />} />
          <Route path="/link-expirado" element={<div data-testid="link-expired-probe">link-expirado</div>} />
          <Route path="/" element={<div data-testid="dashboard-probe">dashboard</div>} />
          <Route path="/internal" element={<div data-testid="internal-probe">internal</div>} />
          <Route path="/internal/tenants" element={<div data-testid="internal-tenants-probe">internal/tenants</div>} />
        </Routes>
      </MemoryRouter>
    </I18nextProvider>,
  )
}

function activeIntent(origem: "convite" | "recuperacao" = "convite") {
  return { origem, estado: "ativo", expiraEm: "2026-12-06T00:15:00.000Z" }
}

beforeEach(() => {
  mocks.getIntent.mockReset().mockResolvedValue(activeIntent())
  mocks.setPassword.mockReset().mockResolvedValue(undefined)
  mocks.toastSuccess.mockReset()
  setAuthIntentProof({ intentId: INTENT_ID, origem: "convite", token: "opaco" })
  useInternalOperator.getState().reset()
  document.cookie = "pendingAuthIntent=; Path=/; Max-Age=0"
})

afterEach(() => {
  clearAuthIntentProof()
  cleanup()
})

describe("SetPasswordPage — borda Nest sem sessão", () => {
  it("origem convite mostra título e política de 15..64", async () => {
    renderAt("/definir-senha?origem=convite")
    expect(await screen.findByRole("heading", { name: /crie sua senha/i })).toBeTruthy()
    expect(screen.getByText(/15 e 64 caracteres/i)).toBeTruthy()
  })

  it("origem recuperação mostra texto próprio", async () => {
    mocks.getIntent.mockResolvedValue(activeIntent("recuperacao"))
    renderAt("/definir-senha?origem=recuperacao")
    expect(await screen.findByRole("heading", { name: /crie uma nova senha/i })).toBeTruthy()
  })

  it("14 code points são recusados sem request", async () => {
    const user = userEvent.setup()
    renderAt("/definir-senha?origem=convite")
    const input = await screen.findByLabelText(/nova senha/i)
    await user.type(input, "é".repeat(13) + "a")
    await user.click(screen.getByRole("button", { name: /salvar senha/i }))
    expect((await screen.findAllByText(/15 e 64 caracteres/i)).length).toBeGreaterThan(0)
    expect(mocks.setPassword).not.toHaveBeenCalled()
  })

  it("senha válida consome token, limpa prova e navega para a raiz", async () => {
    const user = userEvent.setup()
    const { container } = renderAt("/definir-senha?origem=convite")
    expect(container.querySelector('[data-testid="dashboard-probe"]')).toBeNull()
    const input = await screen.findByLabelText(/nova senha/i)
    await user.type(input, PASSWORD)
    await user.click(screen.getByRole("button", { name: /salvar senha/i }))

    await waitFor(() => expect(mocks.setPassword).toHaveBeenCalledWith({
      intentId: INTENT_ID,
      token: "opaco",
      password: PASSWORD,
    }))
    await waitFor(() => expect(mocks.toastSuccess).toHaveBeenCalled())
    expect(await screen.findByTestId("dashboard-probe")).toBeTruthy()
  })

  it("convite com retorno /internal preserva o destino saneado", async () => {
    const user = userEvent.setup()
    renderAt("/definir-senha?origem=convite&retorno=/internal")
    const input = await screen.findByLabelText(/nova senha/i)
    await user.type(input, PASSWORD)
    await user.click(screen.getByRole("button", { name: /salvar senha/i }))
    expect(await screen.findByTestId("internal-probe")).toBeTruthy()
    expect(screen.queryByTestId("dashboard-probe")).toBeNull()
  })

  it("retorno hostil cai na raiz do tenant", async () => {
    const user = userEvent.setup()
    renderAt("/definir-senha?origem=convite&retorno=//evil.com")
    const input = await screen.findByLabelText(/nova senha/i)
    await user.type(input, PASSWORD)
    await user.click(screen.getByRole("button", { name: /salvar senha/i }))
    expect(await screen.findByTestId("dashboard-probe")).toBeTruthy()
    expect(screen.queryByTestId("internal-probe")).toBeNull()
  })

  it("recuperação ignora retorno mesmo quando a URL o traz", async () => {
    mocks.getIntent.mockResolvedValue(activeIntent("recuperacao"))
    const user = userEvent.setup()
    renderAt("/definir-senha?origem=recuperacao&retorno=/internal")
    const input = await screen.findByLabelText(/nova senha/i)
    await user.type(input, PASSWORD)
    await user.click(screen.getByRole("button", { name: /salvar senha/i }))
    expect(await screen.findByTestId("dashboard-probe")).toBeTruthy()
  })

  it("intenção inativa cai em link-expirado sem-sessao", async () => {
    mocks.getIntent.mockResolvedValue({ ...activeIntent(), estado: "usado" })
    renderAt("/definir-senha?origem=convite")
    expect(await screen.findByTestId("link-expired-probe")).toBeTruthy()
  })

  it("sem prova em memória falha fechado mesmo com intenção ativa", async () => {
    clearAuthIntentProof()
    renderAt("/definir-senha?origem=convite")
    expect(await screen.findByTestId("link-expired-probe")).toBeTruthy()
    expect(mocks.setPassword).not.toHaveBeenCalled()
  })

  it("token consumido na borda redireciona com motivo consumido", async () => {
    const { AuthFlowRequestError } = await import("@/modules/auth/service/auth-flows.http")
    mocks.setPassword.mockRejectedValueOnce(new AuthFlowRequestError("consumed"))
    const user = userEvent.setup()
    renderAt("/definir-senha?origem=convite")
    const input = await screen.findByLabelText(/nova senha/i)
    await user.type(input, PASSWORD)
    await user.click(screen.getByRole("button", { name: /salvar senha/i }))
    await waitFor(() => expect(screen.getByTestId("link-expired-probe")).toBeTruthy())
  })

  it("toggle de visibilidade mantém aria-pressed", async () => {
    const user = userEvent.setup()
    renderAt("/definir-senha?origem=convite")
    const input = (await screen.findByLabelText(/nova senha/i)) as HTMLInputElement
    expect(input.type).toBe("password")
    const toggle = screen.getByRole("button", { name: /mostrar senha/i })
    expect(toggle.getAttribute("aria-pressed")).toBe("false")
    await user.click(toggle)
    expect(input.type).toBe("text")
    expect(screen.getByRole("button", { name: /ocultar senha/i }).getAttribute("aria-pressed")).toBe("true")
  })
})
