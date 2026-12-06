import type { Meta, StoryObj } from "@storybook/react-vite"
import { fireEvent, waitFor } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"

import { AuthFlowRequestError } from "@/modules/auth/service/auth-flows.http"
import { ChangePasswordPage, type ChangePasswordResult } from "@/pages/ChangePasswordPage"

const pending = () => new Promise<void>(() => {})
const ok = async (): Promise<void> => {}
const wrongPassword = async (): Promise<void> => {
  throw new AuthFlowRequestError("password-invalid")
}
const rateLimited = async (): Promise<void> => {
  throw new AuthFlowRequestError("rate-limited")
}

function fill(canvas: HTMLElement) {
  fireEvent.change(canvas.querySelector<HTMLInputElement>("#current-password")!, {
    target: { value: "senha-atual-15" },
  })
  fireEvent.change(canvas.querySelector<HTMLInputElement>("#new-password")!, {
    target: { value: "senha-nova-15+" },
  })
}

function submit(canvas: HTMLElement) {
  fill(canvas)
  fireEvent.click(canvas.querySelector<HTMLButtonElement>('button[type="submit"]')!)
}

const meta = {
  title: "Auth/ChangePasswordPage",
  component: ChangePasswordPage,
  parameters: { layout: "centered", a11y: { test: "error" } },
  tags: ["autodocs"],
  decorators: [
    (Story) => (
      <MemoryRouter initialEntries={["/alterar-senha"]}>
        <div className="w-full max-w-md bg-card p-6 text-foreground">
          <Story />
        </div>
      </MemoryRouter>
    ),
  ],
  args: { changePassword: ok as ChangePasswordResult },
} satisfies Meta<typeof ChangePasswordPage>

export default meta
type Story = StoryObj<typeof meta>

/** Estado vazio: formulário pronto, nenhum campo preenchido. */
export const Empty: Story = {}
export const Default: Story = { args: {} }

export const Hover: Story = {
  play: async ({ canvasElement }) => {
    fireEvent.mouseOver(canvasElement.querySelector<HTMLButtonElement>('button[type="submit"]')!)
  },
}

export const Focus: Story = {
  play: async ({ canvasElement }) => {
    canvasElement.querySelector<HTMLInputElement>("#current-password")!.focus()
  },
}

export const Active: Story = {
  play: async ({ canvasElement }) => {
    fireEvent.mouseDown(canvasElement.querySelector<HTMLButtonElement>('button[type="submit"]')!)
  },
}

/** Botão desabilitado durante a submissão pendurada. */
export const Disabled: Story = {
  args: { changePassword: pending },
  play: async ({ canvasElement }) => {
    submit(canvasElement)
    await waitFor(() => {
      const cta = canvasElement.querySelector<HTMLButtonElement>('button[type="submit"]')!
      if (!cta.disabled) throw new Error("CTA deveria estar desabilitado")
    })
  },
}

export const Loading: Story = {
  args: { changePassword: pending },
  play: async ({ canvasElement }) => {
    submit(canvasElement)
  },
}

/** Senha atual errada: erro nomeado, sem e-mail/sub/token na mensagem. */
export const ErrorState: Story = {
  args: { changePassword: wrongPassword },
  play: async ({ canvasElement }) => {
    submit(canvasElement)
    const alert = await waitFor(() => {
      const found = canvasElement.querySelector('[role="alert"]')
      if (!found) throw new Error("alert ausente")
      return found
    })
    if (/senha-atual-15|@/.test(alert.textContent ?? "")) throw new Error("PII vazou")
  },
}

export const RateLimited: Story = {
  args: { changePassword: rateLimited },
  play: async ({ canvasElement }) => {
    submit(canvasElement)
    await waitFor(() => {
      if (!canvasElement.querySelector('[role="alert"]')) throw new Error("alert ausente")
    })
  },
}

export const Success: Story = {
  play: async ({ canvasElement }) => {
    submit(canvasElement)
    await waitFor(() => {
      if (!canvasElement.querySelector('[role="status"]')) throw new Error("sucesso ausente")
    })
  },
}
