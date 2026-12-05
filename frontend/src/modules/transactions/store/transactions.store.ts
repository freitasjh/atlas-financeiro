import { create } from 'zustand'
import {
  createTransaction,
  deleteTransaction,
  listTransactions,
  setTransactionReconciled,
  updateTransaction,
  type ListTransactionsOptions,
  type TransactionCreate,
  type TransactionRow,
  type TransactionUpdate,
} from '../service/transactions.http'
import { useAccountsStore } from '@/modules/accounts/store/accounts.store'

interface LoadOptions extends ListTransactionsOptions {
  silent?: boolean
}

interface TransactionsState {
  transactions: TransactionRow[]
  status: 'idle' | 'loading' | 'ready' | 'error'
  error: string | null
  count: number
  page: number
  pageSize: number
  load: (options?: LoadOptions) => Promise<void>
  create: (input: TransactionCreate) => Promise<TransactionRow>
  update: (id: string, patch: TransactionUpdate) => Promise<TransactionRow>
  remove: (id: string) => Promise<void>
  setPage: (page: number) => void
}

export const useTransactionsStore = create<TransactionsState>((set, get) => ({
  transactions: [],
  status: 'idle',
  error: null,
  count: 0,
  page: 1,
  pageSize: 50,
  async load(options) {
    const page = options?.page ?? get().page
    const pageSize = options?.pageSize ?? get().pageSize
    if (!options?.silent) set({ status: 'loading', error: null })
    try {
      // O contrato v1 limita pageSize a 100; callers de extrato/cards pedem 1000.
      if (pageSize <= 100) {
        const { rows, count } = await listTransactions({ ...options, page, pageSize })
        set({ transactions: rows, count, page, pageSize, status: 'ready', error: null })
        return
      }
      const batchSize = 100
      const start = (page - 1) * pageSize
      const firstBatchPage = Math.floor(start / batchSize) + 1
      const base = (firstBatchPage - 1) * batchSize
      const end = start + pageSize
      const batches: TransactionRow[] = []
      let count = 0
      for (let batchPage = firstBatchPage; base + batches.length < end; batchPage += 1) {
        const batch = await listTransactions({ ...options, page: batchPage, pageSize: batchSize })
        count = batch.count
        batches.push(...batch.rows)
        if (batch.rows.length === 0 || base + batches.length >= count) break
      }
      const offset = start - base
      const rows = batches.slice(offset, offset + pageSize)
      set({ transactions: rows, count, page, pageSize, status: 'ready', error: null })
    } catch (e) {
      set({ status: options?.silent ? get().status : 'error', error: e instanceof Error ? e.message : 'error' })
    }
  },
  async create(input) {
    try {
      const row = await createTransaction(input)
      set({ transactions: [row, ...get().transactions], count: get().count + 1 })
      return row
    } catch (e) {
      try {
        await get().load({ silent: true })
      } catch {
        // ignora falha de ressincronização
      }
      throw e
    } finally {
      try {
        await useAccountsStore.getState().load({ silent: true })
      } catch {
        // ignora falha de recarga de contas
      }
    }
  },
  async update(id, patch) {
    try {
      // `reconciled` não pertence a PATCH /transactions/:id no v1: tem rota própria.
      const { reconciled, ...rest } = patch
      let row: TransactionRow
      if (Object.keys(rest).length > 0) {
        row = await updateTransaction(id, rest)
        if (reconciled !== undefined) row = await setTransactionReconciled(id, reconciled)
      } else if (reconciled !== undefined) {
        row = await setTransactionReconciled(id, reconciled)
      } else {
        throw new Error('invalid-field:body')
      }
      set({ transactions: get().transactions.map((t) => (t.id === id ? row : t)) })
      return row
    } catch (e) {
      try {
        await get().load({ silent: true })
      } catch {
        // ignora falha de ressincronização
      }
      throw e
    } finally {
      try {
        await useAccountsStore.getState().load({ silent: true })
      } catch {
        // ignora falha de recarga de contas
      }
    }
  },
  async remove(id) {
    try {
      await deleteTransaction(id)
      set({ transactions: get().transactions.filter((t) => t.id !== id), count: Math.max(0, get().count - 1) })
    } catch (e) {
      try {
        await get().load({ silent: true })
      } catch {
        // ignora falha de ressincronização
      }
      throw e
    } finally {
      try {
        await useAccountsStore.getState().load({ silent: true })
      } catch {
        // ignora falha de recarga de contas
      }
    }
  },
  setPage(page) {
    set({ page })
  },
}))
