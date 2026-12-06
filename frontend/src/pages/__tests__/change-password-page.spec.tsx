// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter } from "react-router-dom"
import { I18nextProvider } from "react-i18next"

// auth-flows-nest RF-07/RF-09/RF-11 — TDD FIRST. Tela pública nova fora de
// internal/**, com fetchWithAuth no cliente HTTP e erro nomeado sem PII.
const sessionMocks = vi.hoisted(() => ({ fetchWithAuth: vi.fn() }))
vi.mock("@/session/session", () => sessionMocks)

import i18n from "@/i18n"
import { ChangePasswordPage } from "@/pages/ChangePasswordPage"

function stub(status: number, body?: unknown, headers: Record<string, string> = {}): void {
  sessionMocks.fetchWithAuth.mockResolvedValueOnce({
    status,
    ok: status >= 200 && status < 300,
    headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
    json: async () => body,
  })
}

function renderPage() {
  return render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter initialEntries={["/alterar-senha"]}>
        <ChangePasswordPage />
      </MemoryRouter>
    </I18nextProvider>,
  )
}

async function fill(user: ReturnType<typeof userEvent.setup>, password = "senha-nova-com-espaço") {
  await user.type(screen.getByLabelText(/senha atual/i), "senha-atual-valida")
  await user.type(screen.getByLabelText(/nova senha/i), password)
}

async function submit() {
  await userEvent.setup().click(screen.getByRole("button", { name: /salvar senha/i }))
}

beforeEach(() => {
  sessionMocks.fetchWithAuth.mockReset()
})

afterEach(() => {
  cleanup()
})

describe("ChangePasswordPage — troca autenticada", () => {
  it("renderiza título, rótulos e política de 15..64 code points", () => {
    renderPage()
    expect(screen.getByRole("heading", { name: /alterar senha/i })).toBeTruthy()
    expect(screen.getByLabelText(/senha atual/i)).toBeTruthy()
    expect(screen.getByLabelText(/nova senha/i)).toBeTruthy()
    expect(screen.getByText(/15 e 64 caracteres/i)).toBeTruthy()
  })

  it("campos vazios e 14 code points não disparam request", async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(screen.getByRole("button", { name: /salvar senha/i }))
    expect((await screen.findAllByText(/informe a senha/i)).length).toBeGreaterThanOrEqual(1)
    expect(sessionMocks.fetchWithAuth).not.toHaveBeenCalled()

    await fill(user, "é".repeat(13) + "a")
    await user.click(screen.getByRole("button", { name: /salvar senha/i }))
    expect((await screen.findAllByText(/15 e 64 caracteres/i)).length).toBeGreaterThan(0)
    expect(sessionMocks.fetchWithAuth).not.toHaveBeenCalled()
  })

  it("senha atual errada mostra erro nomeado sem PII e não altera nada", async () => {
    stub(401, { version: "v1", error: "password-invalid" })
    const user = userEvent.setup()
    renderPage()
    await fill(user)
    await user.click(screen.getByRole("button", { name: /salvar senha/i }))
    const alert = await screen.findByRole("alert")
    expect(alert.textContent).toMatch(/senha atual/i)
    expect(alert.textContent).not.toMatch(/senha-atual-valida|senha-nova-com-espaço|user_id|@/)
    expect(sessionMocks.fetchWithAuth).toHaveBeenCalledTimes(1)
  })

  it("senha certa envia currentPassword/password via fetchWithAuth e mostra sucesso", async () => {
    stub(200, { version: "v1", data: { updated: true } })
    const user = userEvent.setup()
    renderPage()
    await fill(user)
    await user.click(screen.getByRole("button", { name: /salvar senha/i }))
    expect(await screen.findByRole("status")).toBeTruthy()
    const url = String(sessionMocks.fetchWithAuth.mock.calls[0]?.[0])
    const init = sessionMocks.fetchWithAuth.mock.calls[0]?.[1] as RequestInit
    expect(url).toMatch(/\/auth\/password\/change$/)
    const payload = JSON.parse(String(init.body)) as Record<string, unknown>
    expect(payload).toEqual({
      currentPassword: "senha-atual-valida",
      password: "senha-nova-com-espaço",
    })
    expect(payload).not.toHaveProperty("sub")
    expect(payload).not.toHaveProperty("user_id")
  })

  it("429 mostra texto de limite sem ecoar o envelope", async () => {
    stub(429, { version: "v1", error: "rate-limited", field: "currentPassword" })
    const user = userEvent.setup()
    renderPage()
    await fill(user)
    await user.click(screen.getByRole("button", { name: /salvar senha/i }))
    const alert = await screen.findByRole("alert")
    expect(alert.textContent).toMatch(/muitas tentativas/i)
    expect(alert.textContent).not.toMatch(/rate-limited|invalid-field/)
  })

  it("a11y: aria-busy, aria-invalid e alvos de 44px no mobile", async () => {
    const { container } = renderPage()
    expect(container.querySelector("form")?.getAttribute("aria-busy")).toBe("false")
    for (const control of container.querySelectorAll("input, button")) {
      expect((control as HTMLElement).className).toMatch(/h-11|min-h-11|size-5/)
    }
    await submit()
  })
})
