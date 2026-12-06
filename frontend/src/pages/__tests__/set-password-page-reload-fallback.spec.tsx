// @vitest-environment happy-dom
/**
 * Se o chunk do guard não puder ser carregado, nada impede a saída do
 * primeiro acesso: um hard reload descarta o veredito em memória e o guard
 * re-verifica no hard-load.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter, Route, Routes } from "react-router-dom"
import { I18nextProvider } from "react-i18next"

const mocks = vi.hoisted(() => ({ getIntent: vi.fn(), setPassword: vi.fn(), toastSuccess: vi.fn() }))

vi.mock("@/modules/auth/service/auth-flows.http", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/auth/service/auth-flows.http")>()
  return { ...actual, getPasswordIntent: mocks.getIntent, postPasswordSet: mocks.setPassword }
})
vi.mock("sonner", () => ({ toast: { success: mocks.toastSuccess } }))
vi.mock("@/internal/guard/use-internal-operator", () => {
  throw new Error("chunk do guard indisponível")
})

import i18n from "@/i18n"
import { setAuthIntentProof } from "@/lib/auth-intent-session"
import { SetPasswordPage } from "@/pages/SetPasswordPage"

function renderAt(path: string) {
  return render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/definir-senha" element={<SetPasswordPage />} />
        </Routes>
      </MemoryRouter>
    </I18nextProvider>,
  )
}

beforeEach(() => {
  mocks.getIntent.mockReset().mockResolvedValue({
    origem: "convite", estado: "ativo", expiraEm: "2026-12-06T00:15:00.000Z",
  })
  mocks.setPassword.mockReset().mockResolvedValue(undefined)
  mocks.toastSuccess.mockReset()
  setAuthIntentProof({ intentId: "3f2504e0-4f89-41d3-9a0c-0305e82c3301", origem: "convite", token: "opaco" })
})

afterEach(() => {
  vi.restoreAllMocks()
  cleanup()
})

describe("SetPasswordPage — fallback do reset", () => {
  it("quando chunk do reset falha, hard reload leva ao retorno", async () => {
    const replace = vi.spyOn(window.location, "replace").mockImplementation(() => {})
    const user = userEvent.setup()
    renderAt("/definir-senha?origem=convite&retorno=/internal")
    const input = await screen.findByLabelText(/nova senha/i)
    await user.type(input, "senha-com-espaco-e-unicode-é")
    await user.click(screen.getByRole("button", { name: /salvar senha/i }))

    await waitFor(() => expect(replace).toHaveBeenCalledTimes(1))
    expect(String(replace.mock.calls[0][0])).toContain("#/internal")
  })
})
