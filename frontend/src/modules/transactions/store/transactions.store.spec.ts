import { beforeEach, describe, expect, it, vi } from 'vitest'

const httpMocks = vi.hoisted(() => ({
  listTransactions: vi.fn(),
  createTransaction: vi.fn(),
  updateTransaction: vi.fn(),
  deleteTransaction: vi.fn(),
  setTransactionReconciled: vi.fn(),
}))
const accountsLoad = vi.hoisted(() => vi.fn())
vi.mock('../service/transactions.http', () => httpMocks)
vi.mock('@/modules/accounts/store/accounts.store', () => ({
  useAccountsStore: { getState: () => ({ load: accountsLoad }) },
}))

import type { TransactionRow } from '../service/transactions.http'
import { useTransactionsStore } from './transactions.store'

const ACC = '11111111-2222-4333-8444-555555555555'
const row = (overrides: Partial<TransactionRow> = {}): TransactionRow =>
  ({
    id: 'tx-1',
    user_id: '',
    tenant_id: null,
    account_id: ACC,
    amount_cents: 1000,
    category_id: null,
    created_at: '',
    date: '2026-12-01',
    dedup_hash: null,
    description: 'Mercado',
    fitid: null,
    installment_number: null,
    installment_plan_id: null,
    invoice_id: null,
    is_transfer: false,
    reconciled: false,
    split_group_id: null,
    transfer_destination_account_id: null,
    type: 'expense',
    updated_at: '',
    ...overrides,
  }) as TransactionRow

beforeEach(() => {
  for (const mock of Object.values(httpMocks)) mock.mockReset()
  accountsLoad.mockReset()
  accountsLoad.mockResolvedValue(undefined)
  useTransactionsStore.setState({
    transactions: [],
    status: 'idle',
    error: null,
    count: 0,
    page: 1,
    pageSize: 50,
  })
})

describe('transactions.store — consumidor do client HTTP', () => {
  it('list repassa filtros e publica rows/count', async () => {
    httpMocks.listTransactions.mockResolvedValue({ rows: [row()], count: 1 })

    await useTransactionsStore.getState().load({ page: 2, pageSize: 25, search: 'Mercado', status: 'posted' })

    expect(httpMocks.listTransactions).toHaveBeenCalledWith({
      search: 'Mercado',
      status: 'posted',
      page: 2,
      pageSize: 25,
    })
    expect(useTransactionsStore.getState()).toMatchObject({
      transactions: [row()],
      count: 1,
      page: 2,
      pageSize: 25,
      status: 'ready',
      error: null,
    })
  })

  it('list publica error sem engolir falha', async () => {
    httpMocks.listTransactions.mockRejectedValue(new Error('transactions-failed:500'))
    await expect(useTransactionsStore.getState().load()).resolves.toBeUndefined()
    expect(useTransactionsStore.getState()).toMatchObject({ status: 'error', error: 'transactions-failed:500' })
  })

  it('pageSize > 100 pagina em lotes de 100 preservando filtros', async () => {
    const filters = {
      search: 'Mercado',
      type: 'expense',
      status: 'posted',
      from: '2026-01-01',
      to: '2026-12-31',
    }
    const batch1 = Array.from({ length: 100 }, (_, i) => row({ id: `b1-${i}` }))
    const batch2 = Array.from({ length: 50 }, (_, i) => row({ id: `b2-${i}` }))
    httpMocks.listTransactions.mockImplementation(async (options: Record<string, unknown>) => {
      expect(options.pageSize).toBe(100)
      if (options.page === 1) return { rows: batch1, count: 150 }
      if (options.page === 2) return { rows: batch2, count: 150 }
      return { rows: [], count: 150 }
    })

    await useTransactionsStore.getState().load({ pageSize: 1000, ...filters })

    expect(useTransactionsStore.getState()).toMatchObject({
      status: 'ready',
      error: null,
      count: 150,
      page: 1,
      pageSize: 1000,
    })
    expect(useTransactionsStore.getState().transactions).toHaveLength(150)
    const calls = httpMocks.listTransactions.mock.calls.map((c) => c[0])
    expect(calls.map((c) => c.page)).toEqual([1, 2])
    for (const call of calls) expect(call).toMatchObject({ ...filters, pageSize: 100 })
  })

  it('pageSize > 100 fatia a página pedida dentro dos lotes', async () => {
    httpMocks.listTransactions.mockImplementation(async (options: Record<string, unknown>) => {
      expect(options.pageSize).toBe(100)
      const first = options.page === 2 ? 100 : 200
      return {
        rows: Array.from({ length: 100 }, (_, i) => row({ id: `id-${first + i}` })),
        count: 300,
      }
    })

    await useTransactionsStore.getState().load({ page: 2, pageSize: 150 })

    expect(useTransactionsStore.getState()).toMatchObject({ status: 'ready', count: 300 })
    expect(httpMocks.listTransactions.mock.calls.map((c) => c[0].page)).toEqual([2, 3])
    const ids = useTransactionsStore.getState().transactions.map((t) => t.id)
    expect(ids).toHaveLength(150)
    expect(ids[0]).toBe('id-150')
    expect(ids[149]).toBe('id-299')
  })

  it('create prepend a linha e recarrega contas', async () => {
    const created = row({ id: 'tx-new' })
    httpMocks.createTransaction.mockResolvedValue(created)

    await expect(useTransactionsStore.getState().create({ account_id: ACC, amount_cents: 1000, type: 'expense', date: '2026-12-01' }))
      .resolves.toBe(created)
    expect(useTransactionsStore.getState().transactions).toEqual([created])
    expect(useTransactionsStore.getState().count).toBe(1)
    expect(accountsLoad).toHaveBeenCalledWith({ silent: true })
  })

  it('update envia patch ao client HTTP e substitui a linha', async () => {
    const updated = row({ description: 'Mercado 2' })
    useTransactionsStore.setState({ transactions: [row()] })
    httpMocks.updateTransaction.mockResolvedValue(updated)

    await expect(useTransactionsStore.getState().update('tx-1', { description: 'Mercado 2' })).resolves.toBe(updated)
    expect(httpMocks.updateTransaction).toHaveBeenCalledWith('tx-1', { description: 'Mercado 2' })
    expect(useTransactionsStore.getState().transactions[0]).toEqual(updated)
  })

  it('update com reconciled usa a rota de reconciliação (rota do contrato)', async () => {
    const reconciled = row({ reconciled: true })
    httpMocks.setTransactionReconciled.mockResolvedValue(reconciled)

    await expect(useTransactionsStore.getState().update('tx-1', { reconciled: true })).resolves.toBe(reconciled)
    expect(httpMocks.setTransactionReconciled).toHaveBeenCalledWith('tx-1', true)
    expect(httpMocks.updateTransaction).not.toHaveBeenCalled()
  })

  it('update misto aplica patch e depois reconcilia', async () => {
    const patched = row({ amount_cents: 2000 })
    const reconciled = row({ amount_cents: 2000, reconciled: true })
    httpMocks.updateTransaction.mockResolvedValue(patched)
    httpMocks.setTransactionReconciled.mockResolvedValue(reconciled)

    await expect(useTransactionsStore.getState().update('tx-1', { amount_cents: 2000, reconciled: true })).resolves.toBe(reconciled)
    expect(httpMocks.updateTransaction).toHaveBeenCalledWith('tx-1', { amount_cents: 2000 })
    expect(httpMocks.setTransactionReconciled).toHaveBeenCalledWith('tx-1', true)
  })

  it('remove exclui a linha e recarrega contas', async () => {
    useTransactionsStore.setState({ transactions: [row()], count: 1 })
    httpMocks.deleteTransaction.mockResolvedValue(undefined)

    await expect(useTransactionsStore.getState().remove('tx-1')).resolves.toBeUndefined()
    expect(httpMocks.deleteTransaction).toHaveBeenCalledWith('tx-1')
    expect(useTransactionsStore.getState()).toMatchObject({ transactions: [], count: 0 })
    expect(accountsLoad).toHaveBeenCalledWith({ silent: true })
  })

  it('create falho ressincroniza e propaga erro', async () => {
    httpMocks.createTransaction.mockRejectedValue(new Error('account-negative-balance'))
    httpMocks.listTransactions.mockResolvedValue({ rows: [row()], count: 1 })

    await expect(useTransactionsStore.getState().create({ account_id: ACC, amount_cents: 1, type: 'expense', date: '2026-12-01' }))
      .rejects.toThrow('account-negative-balance')
    expect(httpMocks.listTransactions).toHaveBeenCalled()
  })
})
