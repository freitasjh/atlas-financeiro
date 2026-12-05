// Fachada pública de transactions: mantém nomes/assinaturas/retornos de always
// para os consumidores fora do módulo (BankAccountsScreen, adapters). Toda
// operação passa pelo client HTTP v1 — nenhum cliente supabase legado nem recalc local.

import { TransactionConflictError, transferInternal } from './transactions.http'

export {
  TransactionConflictError,
  TransactionFieldError,
  createTransaction,
  deleteTransaction,
  listAllTransactions,
  listTransactions,
  setTransactionReconciled,
  updateTransaction,
} from './transactions.http'
export type {
  InternalTransferResult,
  ListTransactionsOptions,
  TransactionCreate,
  TransactionRow,
  TransactionUpdate,
} from './transactions.http'

// UI de contas reconhece esta classe para o toast de saldo insuficiente.
export class TransferInsufficientError extends Error {
  constructor() {
    super('transfer-insufficient')
    this.name = 'TransferInsufficientError'
  }
}

export async function executeInternalTransfer(
  sourceAccountId: string,
  targetAccountId: string,
  amountCents: number,
  description: string,
  date: string,
) {
  try {
    return await transferInternal(sourceAccountId, targetAccountId, amountCents, description, date)
  } catch (e) {
    if (e instanceof TransactionConflictError && e.conflict === 'account-negative-balance') {
      throw new TransferInsufficientError()
    }
    throw e
  }
}
