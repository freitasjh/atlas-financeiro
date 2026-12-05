// RF-09 (TDD FIRST) — cliente HTTP v1 de cartões/faturas. Fixa verbo/rota,
// envelope v1, proibições de payload (RF03) e erros nomeados sem PII.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const sessionMocks = vi.hoisted(() => ({ fetchWithAuth: vi.fn() }))
vi.mock('@/session/session', () => sessionMocks)

import type {
  CardTransactionItem,
  CreditCardItem,
  InvoiceItem,
} from '@/contract/v1'
import {
  AccountNotFoundError,
  CardHasHistoryError,
  CardsFieldError,
  CategoryTenantMismatchError,
  InvoiceAlreadyPaidError,
  InvoiceNotFoundError,
  InvoiceNothingToPayError,
  InvoicePaidLockedError,
  InvoiceTenantMismatchError,
  PlanHasHistoryError,
  PurchaseInvoicePaidError,
  createCardPurchaseHttp,
  createCreditCardHttp,
  createInstallmentsHttp,
  createInvoiceHttp,
  deleteCreditCardHttp,
  listCreditCardsHttp,
  listInvoicesHttp,
  payInvoiceHttp,
  recalcInvoiceHttp,
  setDefaultCardHttp,
  updateCreditCardHttp,
} from '../cards.http'

const ID = '3f2504e0-4f89-41d3-9a0c-0305e82c3301'
const ID2 = '4f2504e0-4f89-41d3-9a0c-0305e82c3302'

const card: CreditCardItem = {
  id: ID,
  name: 'Nubank',
  accountId: ID2,
  limitCents: 500000,
  closingDay: 10,
  dueDay: 20,
  last4: '1234',
  holderName: 'Ana',
  expiryMmAa: '12/29',
  theme: 'midnight',
  isDefault: true,
}

const invoice: InvoiceItem = {
  id: ID,
  creditCardId: ID2,
  periodStart: '2026-09-11',
  periodEnd: '2026-10-10',
  dueDate: '2026-10-20',
  status: 'open',
  totalCents: 120000,
  paidCents: 0,
  paidAt: null,
}

const transaction: CardTransactionItem = {
  id: ID,
  accountId: ID2,
  invoiceId: ID,
  categoryId: null,
  installmentPlanId: null,
  installmentNumber: null,
  amountCents: 10000,
  type: 'expense',
  description: 'Compra',
  date: '2026-09-15',
  isTransfer: false,
}

const fetchMock = vi.fn()
function stub(status: number, body?: unknown): void {
  fetchMock.mockResolvedValueOnce({
    status,
    ok: status >= 200 && status < 300,
    json: async () => body,
  })
}
function urlOf(index = 0): string {
  return String(fetchMock.mock.calls[index]?.[0])
}
function initOf(index = 0): RequestInit {
  return (fetchMock.mock.calls[index]?.[1] ?? {}) as RequestInit
}
function bodyOf(index = 0): Record<string, unknown> {
  return JSON.parse(String(initOf(index).body ?? '{}')) as Record<string, unknown>
}
function headersOf(index = 0): Record<string, string> {
  return (initOf(index).headers ?? {}) as Record<string, string>
}

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  sessionMocks.fetchWithAuth.mockReset()
  sessionMocks.fetchWithAuth.mockImplementation((url: string, init: RequestInit) => fetchMock(url, init))
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('cards.http — rotas e envelopes do contrato v1', () => {
  it('GET /credit-cards valida o envelope e não envia corpo', async () => {
    stub(200, { version: 'v1', data: [card] })

    await expect(listCreditCardsHttp()).resolves.toEqual([card])

    expect(urlOf()).toMatch(/\/credit-cards$/)
    expect(initOf().method).toBe('GET')
    expect(headersOf()['Content-Type']).toBeUndefined()
  })

  it('POST /credit-cards envia somente colunas permitidas (sem dono/valor de fatura)', async () => {
    stub(201, { version: 'v1', data: card })

    await expect(
      createCreditCardHttp({
        accountId: ID2,
        name: 'Nubank',
        limitCents: 500000,
        closingDay: 10,
        dueDay: 20,
      }),
    ).resolves.toEqual(card)

    expect(urlOf()).toMatch(/\/credit-cards$/)
    expect(initOf().method).toBe('POST')
    expect(bodyOf()).toEqual({
      accountId: ID2,
      name: 'Nubank',
      limitCents: 500000,
      closingDay: 10,
      dueDay: 20,
    })
  })

  it('PATCH /credit-cards/:id e DELETE /credit-cards/:id', async () => {
    stub(200, { version: 'v1', data: card })
    await expect(updateCreditCardHttp(ID, { name: 'Novo nome' })).resolves.toEqual(card)
    expect(urlOf()).toMatch(new RegExp(`/credit-cards/${ID}$`))
    expect(initOf().method).toBe('PATCH')

    stub(204)
    await expect(deleteCreditCardHttp(ID)).resolves.toBeUndefined()
    expect(initOf(1).method).toBe('DELETE')
    expect(initOf(1).body).toBeUndefined()
  })

  it('POST /credit-cards/set-default leva cardId no corpo', async () => {
    stub(204)
    await expect(setDefaultCardHttp(ID)).resolves.toBeUndefined()
    expect(urlOf()).toMatch(/\/credit-cards\/set-default$/)
    expect(bodyOf()).toEqual({ cardId: ID })
  })

  it('GET /invoices com filtro por cartão e POST /invoices com 4 colunas', async () => {
    stub(200, { version: 'v1', data: [invoice] })
    await expect(listInvoicesHttp(ID2)).resolves.toEqual([invoice])
    expect(urlOf()).toMatch(new RegExp(`/invoices\\?cardId=${ID2}$`))

    stub(201, { version: 'v1', data: invoice })
    await expect(
      createInvoiceHttp({
        creditCardId: ID2,
        periodStart: '2026-09-11',
        periodEnd: '2026-10-10',
        dueDate: '2026-10-20',
      }),
    ).resolves.toEqual(invoice)
    expect(bodyOf(1)).toEqual({
      creditCardId: ID2,
      periodStart: '2026-09-11',
      periodEnd: '2026-10-10',
      dueDate: '2026-10-20',
    })
    expect(JSON.stringify(bodyOf(1))).not.toMatch(/totalCents|paidCents|paidAt|status|userId|tenantId/)
  })

  it('POST /invoices/:id/pay decide valor no servidor (sem amountCents)', async () => {
    stub(200, { version: 'v1', data: { invoiceId: ID, transferId: ID2 } })

    await expect(payInvoiceHttp(ID, { accountId: ID2, date: '2026-09-15' })).resolves.toEqual({
      invoiceId: ID,
      transferId: ID2,
    })

    expect(urlOf()).toMatch(new RegExp(`/invoices/${ID}/pay$`))
    expect(bodyOf()).toEqual({ accountId: ID2, date: '2026-09-15' })
  })

  it('POST /invoices/:id/recalc devolve total inteiro validado', async () => {
    stub(200, { version: 'v1', data: { totalCents: 120000 } })
    await expect(recalcInvoiceHttp(ID)).resolves.toBe(120000)
    expect(urlOf()).toMatch(new RegExp(`/invoices/${ID}/recalc$`))
  })

  it('compra e parcelas usam rotas aditivas e nunca enviam total de fatura', async () => {
    stub(201, { version: 'v1', data: transaction })
    await expect(
      createCardPurchaseHttp({ cardId: ID, description: 'Compra', totalCents: 10000 }),
    ).resolves.toEqual(transaction)
    expect(urlOf()).toMatch(/\/credit-cards\/purchases$/)
    expect(bodyOf()).toEqual({ cardId: ID, description: 'Compra', totalCents: 10000 })
    expect(JSON.stringify(bodyOf())).not.toMatch(/userId|sub|tenantId|total_cents|paid_at|status/)

    stub(201, { version: 'v1', data: { planId: ID, rows: [transaction] } })
    await expect(
      createInstallmentsHttp({ cardId: ID, description: 'Parcela', totalCents: 24000, count: 2 }),
    ).resolves.toEqual({ planId: ID, rows: [transaction] })
    expect(urlOf(1)).toMatch(/\/credit-cards\/installments$/)
    expect(JSON.stringify(bodyOf(1))).not.toMatch(/userId|sub|tenantId|total_cents|paid_at|status/)
  })
})

describe('cards.http — erros nomeados e fail-closed', () => {
  const namedCases: Array<[string, new (...args: never[]) => Error]> = [
    ['card-has-history', CardHasHistoryError],
    ['invoice-not-found', InvoiceNotFoundError],
    ['invoice-already-paid', InvoiceAlreadyPaidError],
    ['invoice-nothing-to-pay', InvoiceNothingToPayError],
    ['invoice-tenant-mismatch', InvoiceTenantMismatchError],
    ['invoice-paid-locked', InvoicePaidLockedError],
    ['account-not-found', AccountNotFoundError],
    ['category-tenant-mismatch', CategoryTenantMismatchError],
    ['plan-has-history', PlanHasHistoryError],
  ]

  for (const [code, ErrorClass] of namedCases) {
    it(`404/409 ${code} vira ${ErrorClass.name} sem corpo cru`, async () => {
      stub(code === 'account-not-found' || code === 'invoice-not-found' ? 404 : 409, {
        version: 'v1',
        error: code,
      })
      await expect(listCreditCardsHttp()).rejects.toBeInstanceOf(ErrorClass)
    })
  }

  it('purchase-invoice-paid mantém classe própria e o id da própria fatura', async () => {
    stub(409, { version: 'v1', error: 'purchase-invoice-paid' })
    const promise = createCardPurchaseHttp({
      cardId: ID,
      description: 'Compra',
      totalCents: 10000,
      targetInvoiceId: ID,
    })
    await expect(promise).rejects.toBeInstanceOf(PurchaseInvoicePaidError)
    await expect(promise).rejects.toMatchObject({ message: 'invoice-already-paid', invoiceId: ID })
  })

  it('400 nomeia campo sem repetir PII do corpo', async () => {
    const badRequest = { version: 'v1', field: 'limitCents', message: 'too_big: 99999999999999999' }
    stub(400, badRequest)
    stub(400, badRequest)
    await expect(listCreditCardsHttp()).rejects.toBeInstanceOf(CardsFieldError)
    await expect(listCreditCardsHttp()).rejects.toMatchObject({
      field: 'limitCents',
      message: 'invalid-field:limitCents',
    })
  })

  it('401 persistente vira login-required; envelope inválido não renderiza valor parcial', async () => {
    stub(401)
    await expect(listCreditCardsHttp()).rejects.toThrow('login-required')

    stub(200, { version: 'v2', data: [card] })
    await expect(listCreditCardsHttp()).rejects.toThrow('invalid-envelope')
  })
})
