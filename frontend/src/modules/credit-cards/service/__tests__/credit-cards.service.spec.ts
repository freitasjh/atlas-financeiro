// RF-09 — fachada: mesmas assinaturas/erros, delegando ao cliente v1.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const http = vi.hoisted(() => ({
  listCreditCardsHttp: vi.fn(),
  createCreditCardHttp: vi.fn(),
  updateCreditCardHttp: vi.fn(),
  deleteCreditCardHttp: vi.fn(),
  listInvoicesHttp: vi.fn(),
  payInvoiceHttp: vi.fn(),
}))
vi.mock('../cards.http', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../cards.http')>()
  return { ...actual, ...http }
})

import type { CreditCardItem, InvoiceItem } from '@/contract/v1'
import {
  CardHasHistoryError,
  InvoiceAlreadyPaidError,
  InvoiceNotFoundError,
  createCreditCard,
  deleteCreditCard,
  listCreditCards,
  listInvoicesByCard,
  payInvoice,
  updateCreditCard,
} from '../credit-cards.service'

const CARD = '3f2504e0-4f89-41d3-9a0c-0305e82c3301'
const ACCOUNT = '4f2504e0-4f89-41d3-9a0c-0305e82c3302'
const INVOICE = '5f2504e0-4f89-41d3-9a0c-0305e82c3303'

const item: CreditCardItem = {
  id: CARD,
  name: 'Nubank',
  accountId: ACCOUNT,
  limitCents: 500000,
  closingDay: 10,
  dueDay: 20,
  last4: '1234',
  holderName: null,
  expiryMmAa: null,
  theme: 'platinum',
  isDefault: false,
}
const invoiceItem: InvoiceItem = {
  id: INVOICE,
  creditCardId: CARD,
  periodStart: '2026-09-11',
  periodEnd: '2026-10-10',
  dueDate: '2026-10-20',
  status: 'open',
  totalCents: 120000,
  paidCents: 0,
  paidAt: null,
}

beforeEach(() => {
  for (const fn of Object.values(http)) fn.mockReset()
})

describe('credit-cards.service — fachada sobre o contrato v1', () => {
  it('lista e projeta para a View snake_case sem perder cêntimos', async () => {
    http.listCreditCardsHttp.mockResolvedValue([item])
    const rows = await listCreditCards()
    expect(rows).toEqual([
      expect.objectContaining({
        id: CARD,
        account_id: ACCOUNT,
        name: 'Nubank',
        limit_cents: 500000,
        closing_day: 10,
        due_day: 20,
        last4: '1234',
        theme: 'platinum',
      }),
    ])
  })

  it('cria cartão com request camelCase, sem dono/brand/valores de fatura', async () => {
    http.createCreditCardHttp.mockResolvedValue(item)
    await createCreditCard({
      name: 'Nubank',
      account_id: ACCOUNT,
      limit_cents: 500000,
      closing_day: 10,
      due_day: 20,
      last4: '1234',
    })
    expect(http.createCreditCardHttp).toHaveBeenCalledWith({
      accountId: ACCOUNT,
      name: 'Nubank',
      limitCents: 500000,
      closingDay: 10,
      dueDay: 20,
      last4: '1234',
      holderName: undefined,
      expiryMmAa: undefined,
      theme: undefined,
    })
    const payload = JSON.stringify(http.createCreditCardHttp.mock.calls[0]?.[0])
    expect(payload).not.toMatch(/user_id|userId|sub|tenant_id|total_cents|paid_cents|status|brand/)
  })

  it('update descarta brand e envia só o patch permitido', async () => {
    http.updateCreditCardHttp.mockResolvedValue(item)
    await updateCreditCard(CARD, {
      name: 'Novo',
      brand: 'visa',
      account_id: ACCOUNT,
      limit_cents: 500000,
      closing_day: 10,
      due_day: 20,
    })
    expect(http.updateCreditCardHttp).toHaveBeenCalledWith(CARD, {
      name: 'Novo',
      accountId: ACCOUNT,
      limitCents: 500000,
      closingDay: 10,
      dueDay: 20,
    })
  })

  it('delete delega ao cliente e preserva card-has-history', async () => {
    http.deleteCreditCardHttp.mockResolvedValueOnce(undefined)
    await expect(deleteCreditCard(CARD)).resolves.toBeUndefined()
    http.deleteCreditCardHttp.mockRejectedValueOnce(new CardHasHistoryError())
    await expect(deleteCreditCard(CARD)).rejects.toBeInstanceOf(CardHasHistoryError)
    expect(http.deleteCreditCardHttp).toHaveBeenCalledTimes(2)
  })

  it('faturas por cartão filtram na borda e preservam total/pago vindos do servidor', async () => {
    http.listInvoicesHttp.mockResolvedValue([invoiceItem])
    const rows = await listInvoicesByCard(CARD)
    expect(http.listInvoicesHttp).toHaveBeenCalledWith(CARD)
    expect(rows[0]).toMatchObject({ total_cents: 120000, paid_cents: 0, status: 'open' })
  })

  it('pay retorna transferId e nunca monta valor/amountCents no cliente', async () => {
    http.payInvoiceHttp.mockResolvedValue({ invoiceId: INVOICE, transferId: ACCOUNT })
    await expect(
      payInvoice({ invoiceId: INVOICE, accountId: ACCOUNT, date: '2026-09-15' }),
    ).resolves.toBe(ACCOUNT)
    expect(http.payInvoiceHttp).toHaveBeenCalledWith(INVOICE, {
      accountId: ACCOUNT,
      date: '2026-09-15',
    })
  })

  it('erros nomeados de pagamento preservam classe e mensagem', async () => {
    http.payInvoiceHttp.mockRejectedValueOnce(new InvoiceAlreadyPaidError())
    await expect(payInvoice({ invoiceId: INVOICE, accountId: ACCOUNT, date: '2026-09-15' })).rejects.toBeInstanceOf(
      InvoiceAlreadyPaidError,
    )
    http.payInvoiceHttp.mockRejectedValueOnce(new InvoiceNotFoundError())
    await expect(payInvoice({ invoiceId: INVOICE, accountId: ACCOUNT, date: '2026-09-15' })).rejects.toBeInstanceOf(
      InvoiceNotFoundError,
    )
  })
})
