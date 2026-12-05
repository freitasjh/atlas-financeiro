// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'

// TDD FIRST — atomicidade da transferência é do servidor. A fachada não
// faz rollback local nem recalc via supabase: apenas repassa o erro da rota v1.

const httpMocks = vi.hoisted(() => ({
  transferInternal: vi.fn(),
  createTransaction: vi.fn(),
  updateTransaction: vi.fn(),
  deleteTransaction: vi.fn(),
  listTransactions: vi.fn(),
  listAllTransactions: vi.fn(),
  setTransactionReconciled: vi.fn(),
  TransactionConflictError: class extends Error {},
}))
vi.mock('../transactions.http', () => httpMocks)
const accMocks = vi.hoisted(() => ({ recalcAccount: vi.fn(), computeAccountBalance: vi.fn() }))
vi.mock('@/modules/accounts/service/accounts.service', () => accMocks)

const SRC = '11111111-2222-4333-8444-555555555555'
const DST = '22222222-3333-4333-8444-555555555555'

beforeEach(() => {
  httpMocks.transferInternal.mockReset()
  accMocks.recalcAccount.mockReset()
  accMocks.computeAccountBalance.mockReset()
})

describe('transferência sem rollback no cliente', () => {
  it('falha da rota é propagada sem recalc/rollback locais', async () => {
    httpMocks.transferInternal.mockRejectedValue(
      Object.assign(new httpMocks.TransactionConflictError('transaction-conflict'), { conflict: 'transaction-conflict' }),
    )
    const { executeInternalTransfer } = await import('../transactions.service')

    await expect(executeInternalTransfer(SRC, DST, 100, 'x', '2026-11-10')).rejects.toThrow('transaction-conflict')
    expect(accMocks.recalcAccount).not.toHaveBeenCalled()
    expect(accMocks.computeAccountBalance).not.toHaveBeenCalled()
  })
})
