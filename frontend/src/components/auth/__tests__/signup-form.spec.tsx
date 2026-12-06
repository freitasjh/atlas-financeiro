// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter } from "react-router-dom"
import { I18nextProvider } from "react-i18next"

// auth-flows-nest RF-02/RF-09/RF-11/RF-12 — signup via borda Nest, DVs e
// máscaras preservados, política de 15..64 code points, 0 chamada legada.
const mocks = vi.hoisted(() => ({ signup: vi.fn(), toastSuccess: vi.fn() }))
vi.mock("@/modules/auth/service/auth-flows.http", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/auth/service/auth-flows.http")>()
  return { ...actual, postSignup: mocks.signup }
})
vi.mock("sonner", () => ({ toast: { success: mocks.toastSuccess } }))

import i18n from "@/i18n"
import ptBR from "@/i18n/messages/pt-BR"
import enUS from "@/i18n/messages/en-US"
import {
  SignupForm,
  cnpjDvOk,
  cpfDvOk,
  maskDocument,
  parseRetryAfterSeconds,
} from "@/components/auth/SignupForm"

const VALID_CPF = "52998224725"
const BAD_DV_CPF = "52998224726"
const VALID_CNPJ = "11444777000161"
const PASSWORD = "senha-com-espaco-e-unicode-é"

function ok(status = 201, retryAfterSeconds: number | null = null) {
  return { status, retryAfterSeconds }
}

function renderForm(plano: string | null = null) {
  return render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter>
        <SignupForm plano={plano} />
      </MemoryRouter>
    </I18nextProvider>,
  )
}

function setDocument(value: string) {
  fireEvent.change(screen.getByLabelText(/cpf|cnpj/i), { target: { value } })
}

async function fillPf(user: ReturnType<typeof userEvent.setup>, cpf = VALID_CPF, password = PASSWORD) {
  await user.type(screen.getByLabelText(/^e-mail$/i), "pessoa@exemplo.com")
  await user.type(screen.getByLabelText(/nome completo/i), "Maria Silva")
  setDocument(cpf)
  fireEvent.change(screen.getByLabelText(/^senha$/i), { target: { value: password } })
}

async function fillPj(user: ReturnType<typeof userEvent.setup>, password = PASSWORD) {
  await user.type(screen.getByLabelText(/^e-mail$/i), "pj@exemplo.com")
  fireEvent.click(screen.getByRole("radio", { name: /pessoa jurídica/i }))
  fireEvent.change(screen.getByLabelText(/razão social/i), { target: { value: "Empresa Ltda" } })
  setDocument(VALID_CNPJ)
  fireEvent.change(screen.getByLabelText(/^senha$/i), { target: { value: password } })
}

async function submit() {
  fireEvent.click(screen.getByRole("button", { name: /criar conta|tentar novamente/i }))
}

beforeEach(() => {
  mocks.signup.mockReset().mockResolvedValue(ok())
  mocks.toastSuccess.mockReset()
})

afterEach(() => cleanup())

describe("signup — puros (DV / máscara / Retry-After)", () => {
  it("DVs espelham o banco e recusam sequências", () => {
    expect(cpfDvOk(VALID_CPF)).toBe(true)
    expect(cpfDvOk(BAD_DV_CPF)).toBe(false)
    expect(cpfDvOk("11111111111")).toBe(false)
    expect(cnpjDvOk(VALID_CNPJ)).toBe(true)
    expect(cnpjDvOk("11444777000162")).toBe(false)
    expect(cnpjDvOk("00000000000000")).toBe(false)
  })

  it("máscara formata CPF/CNPJ e envio usa só dígitos", () => {
    expect(maskDocument(VALID_CPF, "pf")).toBe("529.982.247-25")
    expect(maskDocument(VALID_CNPJ, "pj")).toBe("11.444.777/0001-61")
    expect(maskDocument("529982", "pf")).toBe("529.982")
    expect(maskDocument("abc", "pf")).toBe("")
  })

  it("Retry-After aceita inteiro e descarta o resto", () => {
    expect(parseRetryAfterSeconds("2")).toBe(2)
    expect(parseRetryAfterSeconds("120")).toBe(120)
    expect(parseRetryAfterSeconds("abc")).toBeNull()
    expect(parseRetryAfterSeconds("-3")).toBeNull()
    expect(parseRetryAfterSeconds(null)).toBeNull()
  })
})

describe("signup — contrato v1 e anti-enumeração", () => {
  it("sucesso envia somente os quatro campos do contrato", async () => {
    const user = userEvent.setup()
    renderForm("full")
    await fillPf(user)
    fireEvent.click(screen.getByRole("checkbox"))
    await submit()

    expect(await screen.findByRole("status")).toBeTruthy()
    expect(mocks.signup).toHaveBeenCalledTimes(1)
    expect(mocks.signup).toHaveBeenCalledWith({
      email: "pessoa@exemplo.com",
      password: PASSWORD,
      kind: "pf",
      document: VALID_CPF,
    })
    const body = mocks.signup.mock.calls[0][0] as Record<string, unknown>
    expect(body).not.toHaveProperty("user_id")
    expect(body).not.toHaveProperty("tenant_id")
    expect(body).not.toHaveProperty("razaoSocial")
    expect(body.document).not.toMatch(/[.\-/]/)
    expect(mocks.toastSuccess).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole("alert")).toBeNull()
  })

  it("201 para convite ausente e duplicata são byte-idênticos na UI", async () => {
    const user = userEvent.setup()
    const seen: string[] = []
    for (const status of [201, 201, 201]) {
      cleanup()
      mocks.signup.mockResolvedValue(ok(status))
      renderForm()
      await fillPf(user)
      fireEvent.click(screen.getByRole("checkbox"))
      await submit()
      seen.push((await screen.findByRole("status")).textContent ?? "")
    }
    expect(new Set(seen).size).toBe(1)
    expect(seen[0]).not.toMatch(/já existe|já cadastrado|duplicad|request_id/i)
  })

  it("400 = texto genérico, preserva valores e foca o form", async () => {
    const user = userEvent.setup()
    mocks.signup.mockResolvedValue(ok(400))
    renderForm()
    await fillPf(user)
    fireEvent.click(screen.getByRole("checkbox"))
    await submit()

    const alert = await screen.findByRole("alert")
    expect(alert.textContent).toMatch(/não foi possível/i)
    expect(alert.textContent).not.toMatch(/já existe|duplicad|request_id|GoTrue|Postgres|\d{3}\.\d{3}/i)
    expect((screen.getByLabelText(/^e-mail$/i) as HTMLInputElement).value).toBe("pessoa@exemplo.com")
    await waitFor(() => expect(document.activeElement?.tagName).toBe("FORM"))
    expect(mocks.toastSuccess).not.toHaveBeenCalled()
  })

  it("DV errado gera erro genérico sem request", async () => {
    const user = userEvent.setup()
    renderForm()
    await fillPf(user, BAD_DV_CPF)
    fireEvent.click(screen.getByRole("checkbox"))
    await submit()
    const alert = await screen.findByRole("alert")
    expect(alert.textContent).toMatch(/documento/i)
    expect(alert.textContent).not.toMatch(/dígito|décimo/)
    expect(mocks.signup).not.toHaveBeenCalled()
  })

  it("429 lê Retry-After e trava o CTA até zero", async () => {
    const user = userEvent.setup()
    mocks.signup.mockResolvedValue(ok(429, 1))
    renderForm()
    await fillPf(user)
    fireEvent.click(screen.getByRole("checkbox"))
    await submit()

    const alert = await screen.findByRole("alert")
    expect(alert.getAttribute("aria-live")).toBe("assertive")
    expect(alert.textContent).toContain("1")
    const cta = screen.getByRole("button", { name: /criar conta/i }) as HTMLButtonElement
    expect(cta.disabled).toBe(true)
    await waitFor(() => expect(cta.disabled).toBe(false), { timeout: 3000 })
  })

  it("500/rede mostram retry sem detalhe do erro", async () => {
    const user = userEvent.setup()
    mocks.signup.mockResolvedValue(ok(500))
    renderForm()
    await fillPf(user)
    fireEvent.click(screen.getByRole("checkbox"))
    await submit()
    let alert = await screen.findByRole("alert")
    expect(alert.textContent).not.toMatch(/cadastro-falhou|request_id|GoTrue|Postgres/i)
    expect(screen.getByRole("button", { name: /tentar novamente/i })).toBeTruthy()

    cleanup()
    mocks.signup.mockResolvedValue(ok(0))
    const user2 = userEvent.setup()
    renderForm()
    await fillPf(user2)
    fireEvent.click(screen.getByRole("checkbox"))
    await submit()
    alert = await screen.findByRole("alert")
    expect(alert.textContent).not.toMatch(/fetch failed|user_id|secreto/i)
  })
})

describe("signup — política de senha e a11y", () => {
  it("14 e 65 code points são recusados sem request", async () => {
    const user = userEvent.setup()
    renderForm()
    await fillPf(user, VALID_CPF, "é".repeat(13) + "a")
    fireEvent.click(screen.getByRole("checkbox"))
    await submit()
    expect((await screen.findAllByText(/15 e 64 caracteres/i)).length).toBeGreaterThan(0)
    expect(mocks.signup).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText(/^senha$/i), { target: { value: "é".repeat(65) } })
    await submit()
    expect(mocks.signup).not.toHaveBeenCalled()
  })

  it("15 code points com espaço e Unicode são aceitos; PJ envia só quatro campos", async () => {
    const user = userEvent.setup()
    renderForm()
    await fillPj(user, "é a".repeat(5))
    fireEvent.click(screen.getByRole("checkbox"))
    await submit()
    expect(await screen.findByRole("status")).toBeTruthy()
    expect(mocks.signup).toHaveBeenCalledWith({
      email: "pj@exemplo.com",
      password: "é a".repeat(5),
      kind: "pj",
      document: VALID_CNPJ,
    })
  })

  it("troca PF→PJ limpa documento e anuncia via aria-live", async () => {
    const user = userEvent.setup()
    renderForm()
    setDocument(VALID_CPF)
    await user.click(screen.getByRole("radio", { name: /pessoa jurídica/i }))
    expect((screen.getByLabelText(/cnpj/i) as HTMLInputElement).value).toBe("")
    expect(screen.queryByLabelText(/cpf/i)).toBeNull()
    expect(screen.getByText(/tipo de cadastro alterado/i).getAttribute("aria-live")).toBe("polite")
  })

  it("aceite gera erro inline sem request e foca o checkbox", async () => {
    const user = userEvent.setup()
    renderForm()
    await fillPf(user)
    await submit()
    expect(await screen.findByText(/aceite os termos/i)).toBeTruthy()
    expect(mocks.signup).not.toHaveBeenCalled()
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("checkbox")))
  })

  it("aria-busy, autocomplete, fieldset, eye e alvos 44px", async () => {
    const user = userEvent.setup()
    const { container } = renderForm()
    const form = container.querySelector("form") as HTMLFormElement
    expect(form.hasAttribute("novalidate")).toBe(true)
    expect(form.getAttribute("aria-busy")).toBe("false")
    expect(screen.getByLabelText(/^e-mail$/i).getAttribute("autocomplete")).toBe("email")
    const password = screen.getByLabelText(/^senha$/i) as HTMLInputElement
    expect(password.getAttribute("autocomplete")).toBe("new-password")
    const fieldset = container.querySelector("fieldset") as HTMLFieldSetElement
    expect(fieldset.querySelector("legend")).toBeTruthy()
    const eye = screen.getByRole("button", { name: /mostrar senha/i })
    expect(eye.className).toContain("min-h-11")
    await user.click(eye)
    expect(password.type).toBe("text")
    for (const name of [/entrar/i, /pedir convite/i]) {
      expect((screen.getByRole("link", { name }) as HTMLAnchorElement).className).toContain("min-h-11")
    }
  })

  it("aria-invalid/aria-describedby ligam erro ao campo", async () => {
    const user = userEvent.setup()
    renderForm()
    await user.type(screen.getByLabelText(/^e-mail$/i), "invalido")
    fireEvent.click(screen.getByRole("checkbox"))
    await submit()
    await screen.findByText(/e-mail válido/i)
    expect(screen.getByLabelText(/^e-mail$/i).getAttribute("aria-invalid")).toBe("true")
    expect(screen.getByLabelText(/^e-mail$/i).getAttribute("aria-describedby")).toBe("signup-email-error")
  })
})

describe("signup — i18n e higiene de escopo", () => {
  it("catálogos pt-BR/en-US têm as mesmas chaves auth.signup", () => {
    expect(Object.keys(ptBR.auth.signup).sort()).toEqual(Object.keys(enUS.auth.signup).sort())
    for (const catalog of [ptBR, enUS]) {
      expect(catalog.auth.signup.rateLimited).toContain("{{seconds}}")
      expect(catalog.auth.signup.termsVersion).toBe("termos-2026-11-v1")
    }
  })

  it("componente não contém byteLength, min(6) ou chamada legada", () => {
    const source = readFileSync(resolve(process.cwd(), "frontend/src/components/auth/SignupForm.tsx"), "utf8")
    expect(source).not.toMatch(/byteLength|min\(6\)|supabase|functions\.invoke|GoTrue|Postgres/i)
  })
})
