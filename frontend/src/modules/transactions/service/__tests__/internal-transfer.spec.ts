// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'

// TDD FIRST — fachada pública da transferência: mesma assinatura/retorno de
// sempre, agora apoiada na rota Nest POST /transactions/transfer (antes: supabase).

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

const SRC = '11111111-2222-4333-8444-555555555555'
const DST = '22222222-3333-4333-8444-555555555555'

function result() {
  return {
    outRow: { id: 'out-1', account_id: SRC, type: 'expense', amount_cents: 5000, reconciled: true },
    inRow: { id: 'in-1', account_id: DST, type: 'income', amount_cents: 5000, reconciled: true },
    splitGroupId: 'split-1',
  }
}

beforeEach(() => {
  httpMocks.transferInternal.mockReset()
  httpMocks.transferInternal.mockResolvedValue(result())
})

describe('executeInternalTransfer — fachada HTTP', () => {
  it('repassa os parâmetros e devolve {outRow,inRow,splitGroupId}', async () => {
    const { executeInternalTransfer } = await import('../transactions.service')

    await expect(executeInternalTransfer(SRC, DST, 5000, 'Aporte', '2026-11-10')).resolves.toEqual(result())
    expect(httpMocks.transferInternal).toHaveBeenCalledWith(SRC, DST, 5000, 'Aporte', '2026-11-10')
  })

  it('account-negative-balance → TransferInsufficientError (contrato da UI de contas)', async () => {
    httpMocks.transferInternal.mockRejectedValue(
      Object.assign(new httpMocks.TransactionConflictError('account-negative-balance'), { conflict: 'account-negative-balance' }),
    )
    const { executeInternalTransfer, TransferInsufficientError } = await import('../transactions.service')

    await expect(executeInternalTransfer(SRC, DST, 5000, 'Aporte', '2026-11-10')).rejects.toBeInstanceOf(TransferInsufficientError)
  })

  it('outros erros não são engolidos', async () => {
    httpMocks.transferInternal.mockRejectedValue(new Error('boom'))
    const { executeInternalTransfer } = await import('../transactions.service')

    await expect(executeInternalTransfer(SRC, DST, 5000, 'Aporte', '2026-11-10')).rejects.toThrow('boom')
  })
})
