// RF-06/RF-07/RF-09 — compras e parcelas pela borda Nest; compensação e
// provisão vivem no servidor. A fachada apenas valida entrada e projeta a saída.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const http = vi.hoisted(() => ({
  createCardPurchaseHttp: vi.fn(),
  createInstallmentsHttp: vi.fn(),
}))
vi.mock('../cards.http', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../cards.http')>()
  return { ...actual, ...http }
})

import type { CardTransactionItem } from '@/contract/v1'
import {
  PurchaseInvoicePaidError,
  createCardPurchase,
  createInstallmentPurchase,
} from '../credit-cards.service'

const CARD = '3f2504e0-4f89-41d3-9a0c-0305e82c3301'
const ACCOUNT = '4f2504e0-4f89-41d3-9a0c-0305e82c3302'
const INVOICE = '5f2504e0-4f89-41d3-9a0c-0305e82c3303'
const CATEGORY = '6f2504e0-4f89-41d3-9a0c-0305e82c3304'

const card = { id: CARD, account_id: ACCOUNT, closing_day: 10, due_day: 20 }
const row: CardTransactionItem = {
  id: '7f2504e0-4f89-41d3-9a0c-0305e82c3305',
  accountId: ACCOUNT,
  invoiceId: INVOICE,
  categoryId: CATEGORY,
  installmentPlanId: null,
  installmentNumber: null,
  amountCents: 10000,
  type: 'expense',
  description: 'Compra',
  date: '2026-09-15',
  isTransfer: false,
}

beforeEach(() => {
  http.createCardPurchaseHttp.mockReset()
  http.createInstallmentsHttp.mockReset()
})

describe('createCardPurchase — fachada', () => {
  it('envia 1 compra em cents inteiros e projeta a linha', async () => {
    http.createCardPurchaseHttp.mockResolvedValue(row)
    const result = await createCardPurchase(card, {
      description: 'Compra',
      totalCents: 10000,
      date: '2026-09-15',
      categoryId: CATEGORY,
      competenceNote: 'presente',
    })
    expect(http.createCardPurchaseHttp).toHaveBeenCalledWith({
      cardId: CARD,
      description: 'Compra',
      totalCents: 10000,
      date: '2026-09-15',
      categoryId: CATEGORY,
      competenceNote: 'presente',
    })
    expect(result).toMatchObject({
      id: row.id,
      account_id: ACCOUNT,
      invoice_id: INVOICE,
      category_id: CATEGORY,
      amount_cents: 10000,
      is_transfer: false,
      type: 'expense',
    })
  })

  it('valida descrição, cêntimos e data antes de qualquer request', async () => {
    await expect(
      createCardPurchase(card, { description: ' ', totalCents: 100, date: '2026-09-15' }),
    ).rejects.toThrow('description obrigatória')
    await expect(
      createCardPurchase(card, { description: 'Compra', totalCents: 10.5, date: '2026-09-15' }),
    ).rejects.toThrow('sem float')
    await expect(
      createCardPurchase(card, { description: 'Compra', totalCents: -1, date: '2026-09-15' }),
    ).rejects.toThrow('sem float')
    await expect(
      createCardPurchase(card, { description: 'Compra', totalCents: 100, date: '15/09/2026' }),
    ).rejects.toThrow('YYYY-MM-DD')
    expect(http.createCardPurchaseHttp).not.toHaveBeenCalled()
  })

  it('erros nomeados do guard chegam sem reescrita', async () => {
    http.createCardPurchaseHttp.mockRejectedValueOnce(new PurchaseInvoicePaidError(INVOICE))
    await expect(
      createCardPurchase(card, { description: 'Compra', totalCents: 100, date: '2026-09-15' }),
    ).rejects.toBeInstanceOf(PurchaseInvoicePaidError)
  })

  it('alocação retroativa passa targetInvoiceId sem gravar fatura localmente', async () => {
    http.createCardPurchaseHttp.mockResolvedValue(row)
    await createCardPurchase(card, {
      description: 'Compra',
      totalCents: 100,
      date: '2026-09-15',
      targetInvoiceId: INVOICE,
    })
    expect(http.createCardPurchaseHttp).toHaveBeenCalledWith(
      expect.objectContaining({ targetInvoiceId: INVOICE }),
    )
  })
})

describe('createInstallmentPurchase — fachada', () => {
  it('delega as parcelas e projeta todas as linhas', async () => {
    http.createInstallmentsHttp.mockResolvedValue({ planId: INVOICE, rows: [row, { ...row, id: ACCOUNT }] })
    const result = await createInstallmentPurchase(card, {
      description: 'Parcela',
      totalCents: 20000,
      count: 2,
      firstDate: '2026-09-15',
      categoryId: CATEGORY,
    })
    expect(http.createInstallmentsHttp).toHaveBeenCalledWith({
      cardId: CARD,
      description: 'Parcela',
      totalCents: 20000,
      count: 2,
      firstDate: '2026-09-15',
      categoryId: CATEGORY,
    })
    expect(result.planId).toBe(INVOICE)
    expect(result.rows).toHaveLength(2)
    expect(result.rows[0]).toMatchObject({
      installment_plan_id: row.installmentPlanId,
      amount_cents: 10000,
    })
  })

  it('mantém fail-high em cêntimos inválidos', async () => {
    await expect(
      createInstallmentPurchase(card, {
        description: 'Parcela',
        totalCents: 1.2,
        count: 2,
        firstDate: '2026-09-15',
      }),
    ).rejects.toThrow('sem float')
    expect(http.createInstallmentsHttp).not.toHaveBeenCalled()
  })
})
