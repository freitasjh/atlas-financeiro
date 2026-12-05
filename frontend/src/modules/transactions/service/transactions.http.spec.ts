import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// TDD FIRST — cliente HTTP v1 de transactions. Fixa rota/verbo/payload,
// envelopes, mapeamento camelCase → TransactionRow e os erros do contrato.

const sessionMocks = vi.hoisted(() => ({ fetchWithAuth: vi.fn() }))
vi.mock('@/session/session', () => sessionMocks)

import type {
  FieldErrorEnvelope,
  TransactionEnvelope,
  TransactionItem,
  TransactionListEnvelope,
  TransferEnvelope,
} from '@/contract/v1'
import {
  TransactionConflictError,
  TransactionFieldError,
  createTransaction,
  deleteTransaction,
  listAllTransactions,
  listTransactions,
  setTransactionReconciled,
  transferInternal,
  updateTransaction,
} from './transactions.http'

const ID = '3f2504e0-4f89-41d3-9a0c-0305e82c3301'
const ACC = '11111111-2222-4333-8444-555555555555'
const DEST = '22222222-3333-4333-8444-555555555555'
const OUT = 'aaaaaaaa-2222-4333-8444-555555555555'
const IN = 'bbbbbbbb-3333-4333-8444-555555555555'
const SPLIT = 'cccccccc-4444-4333-8444-555555555555'

const item: TransactionItem = {
  id: ID,
  accountId: ACC,
  categoryId: null,
  installmentPlanId: null,
  invoiceId: null,
  installmentNumber: null,
  amountCents: 12345,
  type: 'expense',
  description: 'Mercado',
  date: '2026-12-01',
  isTransfer: false,
  reconciled: false,
  status: 'posted',
}

const envelope: TransactionEnvelope = { version: 'v1', data: item }
const listEnvelope: TransactionListEnvelope = {
  version: 'v1',
  data: { items: [item], total: 7, page: 2, pageSize: 50 },
}
const transferEnvelope: TransferEnvelope = {
  version: 'v1',
  data: { outId: OUT, inId: IN, splitGroupId: SPLIT },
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
  return JSON.parse(String(initOf(index).body)) as Record<string, unknown>
}

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  sessionMocks.fetchWithAuth.mockReset()
  sessionMocks.fetchWithAuth.mockImplementation(
    (url: string, init: RequestInit = {}) =>
      fetchMock(url, {
        ...init,
        headers: { ...((init.headers ?? {}) as Record<string, string>), Authorization: 'Bearer token-1' },
      }),
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('transactions.http — lista paginada', () => {
  it('envia page/pageSize/search/type/status/from/to e mapeia envelope → {rows,count}', async () => {
    stub(200, listEnvelope)

    const result = await listTransactions({
      page: 2,
      pageSize: 50,
      search: 'mercado',
      type: 'expense',
      status: 'posted',
      from: '2026-12-01',
      to: '2026-12-05',
    })

    expect(result.count).toBe(7)
    expect(result.rows).toHaveLength(1)
    expect(result.rows[0]).toMatchObject({
      id: ID,
      account_id: ACC,
      invoice_id: null,
      installment_number: null,
      category_id: null,
      installment_plan_id: null,
      amount_cents: 12345,
      type: 'expense',
      description: 'Mercado',
      date: '2026-12-01',
      is_transfer: false,
      reconciled: false,
    })
    const url = new URL(urlOf())
    expect(url.pathname).toMatch(/\/transactions$/)
    expect(Object.fromEntries(url.searchParams.entries())).toEqual({
      page: '2',
      pageSize: '50',
      search: 'mercado',
      type: 'expense',
      status: 'posted',
      from: '2026-12-01',
      to: '2026-12-05',
    })
    expect(initOf().method).toBe('GET')
    expect(sessionMocks.fetchWithAuth).toHaveBeenCalledTimes(1)
  })

  it('mapeia invoiceId/installmentNumber para a linha usada pela tela de fatura', async () => {
    const invoiceId = 'aaaaaaaa-2222-4333-8444-555555555555'
    stub(200, {
      version: 'v1',
      data: {
        items: [{ ...item, invoiceId, installmentNumber: 3 }],
        total: 1,
        page: 1,
        pageSize: 50,
      },
    })

    const result = await listTransactions()

    expect(result.rows[0]).toMatchObject({
      invoice_id: invoiceId,
      installment_number: 3,
    })
  })

  it('omite filtros vazios e usa page/pageSize padrão', async () => {
    stub(200, { version: 'v1', data: { items: [], total: 0, page: 1, pageSize: 50 } })

    await expect(listTransactions()).resolves.toEqual({ rows: [], count: 0 })

    expect(new URL(urlOf()).searchParams.toString()).toBe('page=1&pageSize=50')
  })

  it('listAllTransactions pagina com pageSize 100 (teto do contrato)', async () => {
    stub(200, { version: 'v1', data: { items: [item], total: 1, page: 1, pageSize: 100 } })

    await expect(listAllTransactions()).resolves.toEqual([expect.objectContaining({ id: ID })])
    expect(new URL(urlOf()).searchParams.get('pageSize')).toBe('100')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe('transactions.http — escrita', () => {
  it('cria via POST /transactions com request v1 (sem campos legados)', async () => {
    stub(201, envelope)

    const row = await createTransaction({
      account_id: ACC,
      amount_cents: 12345,
      type: 'expense',
      description: 'Mercado',
      category_id: null,
      date: '2026-12-01',
      reconciled: true,
      is_transfer: true,
      transfer_destination_account_id: DEST,
      installment_plan_id: null,
    })

    expect(row.id).toBe(ID)
    expect(initOf().method).toBe('POST')
    expect(bodyOf()).toEqual({
      accountId: ACC,
      amountCents: 12345,
      type: 'expense',
      description: 'Mercado',
      categoryId: null,
      date: '2026-12-01',
    })
  })

  it('atualiza via PATCH /transactions/:id e ignora reconciled do patch', async () => {
    stub(200, envelope)

    const row = await updateTransaction(ID, {
      amount_cents: 2000,
      description: '  Mercado  ',
      reconciled: true,
      is_transfer: false,
      transfer_destination_account_id: null,
    })

    expect(row.amount_cents).toBe(12345)
    expect(initOf().method).toBe('PATCH')
    expect(urlOf()).toMatch(new RegExp(`/transactions/${ID}$`))
    expect(bodyOf()).toEqual({ amountCents: 2000, description: 'Mercado' })
  })

  it('exclui via DELETE /transactions/:id sem ler corpo (204)', async () => {
    const json = vi.fn(async () => {
      throw new Error('json() não deveria ser chamado em 204')
    })
    fetchMock.mockResolvedValueOnce({ status: 204, ok: true, json })

    await expect(deleteTransaction(ID)).resolves.toBeUndefined()
    expect(json).not.toHaveBeenCalled()
    expect(initOf().method).toBe('DELETE')
  })

  it('marca reconciliado via PATCH /transactions/:id/reconciled', async () => {
    stub(200, { version: 'v1', data: { ...item, reconciled: true, status: 'reconciled' } })

    const row = await setTransactionReconciled(ID, true)

    expect(row.reconciled).toBe(true)
    expect(initOf().method).toBe('PATCH')
    expect(urlOf()).toMatch(new RegExp(`/transactions/${ID}/reconciled$`))
    expect(bodyOf()).toEqual({ reconciled: true })
  })

  it('transfere via POST /transactions/transfer e devolve as duas linhas mapeadas', async () => {
    stub(201, transferEnvelope)

    const result = await transferInternal(ACC, DEST, 5000, 'Aporte', '2026-12-05')

    expect(initOf().method).toBe('POST')
    expect(urlOf()).toMatch(/\/transactions\/transfer$/)
    expect(bodyOf()).toEqual({
      sourceAccountId: ACC,
      targetAccountId: DEST,
      amountCents: 5000,
      description: 'Aporte',
      date: '2026-12-05',
    })
    expect(result.splitGroupId).toBe(SPLIT)
    expect(result.outRow).toMatchObject({
      id: OUT,
      account_id: ACC,
      type: 'expense',
      amount_cents: 5000,
      reconciled: true,
      split_group_id: SPLIT,
    })
    expect(result.inRow).toMatchObject({
      id: IN,
      account_id: DEST,
      type: 'income',
      amount_cents: 5000,
      reconciled: true,
      split_group_id: SPLIT,
    })
  })

  it('valida parâmetros da transferência antes de qualquer fetch', async () => {
    await expect(transferInternal(ACC, ACC, 100, 'x', '2026-12-05')).rejects.toThrow('transfer-same-account')
    await expect(transferInternal(ACC, DEST, 0, 'x', '2026-12-05')).rejects.toThrow('transfer-invalid-amount')
    await expect(transferInternal(ACC, DEST, 100, 'x', '2026-12')).rejects.toThrow('transfer-invalid-date')
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('transactions.http — erros do contrato', () => {
  const fieldError: FieldErrorEnvelope = { version: 'v1', field: 'amountCents', message: 'deve ser positivo' }

  it('400 → TransactionFieldError com o campo do fieldErrorEnvelope', async () => {
    stub(400, fieldError)
    await expect(createTransaction({ account_id: ACC, amount_cents: 0, type: 'expense', date: '2026-12-01' }))
      .rejects.toBeInstanceOf(TransactionFieldError)
    stub(400, fieldError)
    await expect(listTransactions()).rejects.toBeInstanceOf(TransactionFieldError)
  })

  it('401 → login-required (wrapper já tentou refresh)', async () => {
    stub(401, null)
    await expect(listTransactions()).rejects.toThrow('login-required')
  })

  it('404 → transaction-not-found', async () => {
    stub(404, null)
    await expect(deleteTransaction(ID)).rejects.toThrow('transaction-not-found')
  })

  it('409 → TransactionConflictError preservando account-negative-balance e transaction-conflict', async () => {
    for (const conflict of ['account-negative-balance', 'transaction-conflict'] as const) {
      stub(409, { version: 'v1', error: conflict })
      try {
        await createTransaction({ account_id: ACC, amount_cents: 1, type: 'expense', date: '2026-12-01' })
        throw new Error('deveria rejeitar')
      } catch (e) {
        expect(e).toBeInstanceOf(TransactionConflictError)
        expect((e as TransactionConflictError).conflict).toBe(conflict)
        expect((e as Error).message).toBe(conflict)
      }
    }
  })

  it('500 não é engolido', async () => {
    stub(500, null)
    await expect(listTransactions()).rejects.toThrow('transactions-failed:500')
  })
})
