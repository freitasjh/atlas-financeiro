import { beforeEach, describe, expect, it, vi } from 'vitest'

// TDD FIRST — o recalc de saldo passou a ser do backend (Nest). A fachada
// frontend apenas delega ao client HTTP v1: nenhum supabase/recalc local (dívida legada).

const httpMocks = vi.hoisted(() => ({
  listTransactions: vi.fn(),
  createTransaction: vi.fn(),
  updateTransaction: vi.fn(),
  deleteTransaction: vi.fn(),
  listAllTransactions: vi.fn(),
  setTransactionReconciled: vi.fn(),
  transferInternal: vi.fn(),
  TransactionConflictError: class extends Error {},
}))
vi.mock('../transactions.http', () => httpMocks)
const accMocks = vi.hoisted(() => ({ recalcAccount: vi.fn(), computeAccountBalance: vi.fn() }))
vi.mock('@/modules/accounts/service/accounts.service', () => accMocks)

const ACC = '11111111-2222-4333-8444-555555555555'
const row = { id: 'tx-1', account_id: ACC, reconciled: false }

beforeEach(() => {
  httpMocks.listTransactions.mockReset()
  httpMocks.createTransaction.mockReset()
  httpMocks.updateTransaction.mockReset()
  httpMocks.deleteTransaction.mockReset()
  httpMocks.setTransactionReconciled.mockReset()
  accMocks.recalcAccount.mockReset()
  accMocks.computeAccountBalance.mockReset()
  httpMocks.listTransactions.mockResolvedValue({ rows: [row], count: 1 })
  httpMocks.createTransaction.mockResolvedValue(row)
  httpMocks.updateTransaction.mockResolvedValue(row)
  httpMocks.deleteTransaction.mockResolvedValue(undefined)
  httpMocks.setTransactionReconciled.mockResolvedValue({ ...row, reconciled: true })
})

describe('transactions.service — fachada sobre o client HTTP', () => {
  it('create/update/delete/reconciled/list delegam ao client', async () => {
    const service = await import('../transactions.service')

    await expect(service.createTransaction({ account_id: ACC, amount_cents: 100, type: 'expense', date: '2026-12-01' })).resolves.toBe(row)
    await expect(service.updateTransaction('tx-1', { amount_cents: 200 })).resolves.toBe(row)
    await expect(service.deleteTransaction('tx-1')).resolves.toBeUndefined()
    await expect(service.setTransactionReconciled('tx-1', true)).resolves.toEqual({ ...row, reconciled: true })
    await expect(service.listTransactions({ page: 1 })).resolves.toEqual({ rows: [row], count: 1 })

    expect(httpMocks.createTransaction).toHaveBeenCalledTimes(1)
    expect(httpMocks.updateTransaction).toHaveBeenCalledWith('tx-1', { amount_cents: 200 })
    expect(httpMocks.deleteTransaction).toHaveBeenCalledWith('tx-1')
    expect(httpMocks.setTransactionReconciled).toHaveBeenCalledWith('tx-1', true)
    expect(accMocks.recalcAccount).not.toHaveBeenCalled()
    expect(accMocks.computeAccountBalance).not.toHaveBeenCalled()
  })

  it('propaga erro do client sem engolir', async () => {
    httpMocks.createTransaction.mockRejectedValue(new Error('account-negative-balance'))
    const { createTransaction } = await import('../transactions.service')

    await expect(createTransaction({ account_id: ACC, amount_cents: 1, type: 'expense', date: '2026-12-01' }))
      .rejects.toThrow('account-negative-balance')
  })
})
