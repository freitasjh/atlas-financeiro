import {
  createTransactionRequest,
  fieldErrorEnvelopeSchema,
  listTransactionsQuery,
  setTransactionReconciledRequest,
  transactionEnvelope,
  transactionListEnvelope,
  transactionWriteConflictEnvelope,
  transferEnvelope,
  transferRequest,
  updateTransactionRequest,
  type TransactionItem,
} from '@/contract/v1'
import { fetchWithAuth } from '@/session/session'

//Cliente HTTP v1 de transactions. Dono vem do token (fetchWithAuth); payloads
//usam somente os schemas congelados. Nenhum cliente remoto legado, nenhum
//recalc local — o backend recalcula saldos na mesma transação.

const API_BASE =
  (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ??
  (import.meta.env.DEV ? 'http://localhost:3001' : '')
const TRANSACTIONS_URL = `${API_BASE}/transactions`

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

// Projeção legada consumida por adapters/statement. Nenhum tipo de schema
// remoto atravessa esta borda — apenas o contrato v1 é fonte de dados.
export interface TransactionRow {
  id: string
  user_id: string
  tenant_id: string | null
  account_id: string
  amount_cents: number
  category_id: string | null
  created_at: string
  date: string
  dedup_hash: string | null
  description: string
  fitid: string | null
  installment_number: number | null
  installment_plan_id: string | null
  invoice_id: string | null
  is_transfer: boolean
  reconciled: boolean
  split_group_id: string | null
  transfer_destination_account_id: string | null
  type: string
  updated_at: string
}

export interface TransactionCreate {
  account_id: string
  amount_cents: number
  type: string
  description?: string
  category_id?: string | null
  date: string
  is_transfer?: boolean
  transfer_destination_account_id?: string | null
  reconciled?: boolean
  installment_plan_id?: string | null
}

export interface TransactionUpdate {
  account_id?: string
  is_transfer?: boolean
  transfer_destination_account_id?: string | null
  description?: string
  amount_cents?: number
  type?: string
  category_id?: string | null
  date?: string
  reconciled?: boolean
}

export interface ListTransactionsOptions {
  page?: number
  pageSize?: number
  search?: string
  type?: string
  status?: string
  from?: string
  to?: string
}

export interface InternalTransferResult {
  outRow: TransactionRow
  inRow: TransactionRow
  splitGroupId: string
}

/** 400 do contrato: campo rejeitado pelo strictObject. */
export class TransactionFieldError extends Error {
  readonly field: string

  constructor(field: string, message: string) {
    super(`${field}: ${message}`)
    this.name = 'TransactionFieldError'
    this.field = field
  }
}

/** 409 do contrato: `account-negative-balance` ou `transaction-conflict`. */
export class TransactionConflictError extends Error {
  readonly conflict: 'account-negative-balance' | 'transaction-conflict'

  constructor(conflict: 'account-negative-balance' | 'transaction-conflict') {
    super(conflict)
    this.name = 'TransactionConflictError'
    this.conflict = conflict
  }
}

interface SendOptions {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  body?: unknown
}

async function send(path: string, options: SendOptions): Promise<Response> {
  const headers: Record<string, string> = {}
  if (options.body !== undefined) headers['Content-Type'] = 'application/json'
  return fetchWithAuth(`${TRANSACTIONS_URL}${path}`, {
    method: options.method,
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  })
}

async function safeJson(response: Response): Promise<unknown> {
  try {
    return await response.json()
  } catch {
    return null
  }
}

async function throwForStatus(response: Response): Promise<never> {
  if (response.status === 401) throw new Error('login-required')
  if (response.status === 400) {
    const parsed = fieldErrorEnvelopeSchema.safeParse(await safeJson(response))
    if (parsed.success) throw new TransactionFieldError(parsed.data.field, parsed.data.message)
    throw new Error('invalid-field')
  }
  if (response.status === 404) throw new Error('transaction-not-found')
  if (response.status === 409) {
    const parsed = transactionWriteConflictEnvelope.safeParse(await safeJson(response))
    if (parsed.success) throw new TransactionConflictError(parsed.data.error)
    throw new Error('transaction-conflict')
  }
  throw new Error(`transactions-failed:${response.status}`)
}

// O contrato não expõe user_id/fitid/split_group_id; a projeção preenche os
// campos legados que os adapters/statement ainda consomem. `invoice_id` e
// `installment_number` vêm do item v1 e alimentam a tabela da fatura.
function itemToRow(item: TransactionItem): TransactionRow {
  return {
    id: item.id,
    user_id: '',
    tenant_id: null,
    account_id: item.accountId,
    amount_cents: item.amountCents,
    category_id: item.categoryId,
    created_at: '',
    date: item.date,
    dedup_hash: null,
    description: item.description,
    fitid: null,
    installment_number: item.installmentNumber,
    installment_plan_id: item.installmentPlanId,
    invoice_id: item.invoiceId,
    is_transfer: item.isTransfer,
    reconciled: item.reconciled,
    split_group_id: null,
    transfer_destination_account_id: null,
    type: item.type,
    updated_at: '',
  }
}

function transferRow(
  id: string,
  accountId: string,
  type: 'income' | 'expense',
  amountCents: number,
  description: string,
  date: string,
  splitGroupId: string,
): TransactionRow {
  return {
    ...itemToRow({
      id,
      accountId,
      categoryId: null,
      installmentPlanId: null,
      invoiceId: null,
      installmentNumber: null,
      amountCents,
      type,
      description,
      date,
      isTransfer: false,
      reconciled: true,
      status: 'reconciled',
    }),
    split_group_id: splitGroupId,
  }
}

function nonEmptyDescription(value: string | undefined): string | undefined {
  const trimmed = value?.trim() ?? ''
  return trimmed.length > 0 ? trimmed : undefined
}

/** `GET /transactions` com filtros do contrato; envelope → {rows,count}. */
export async function listTransactions(
  options?: ListTransactionsOptions,
): Promise<{ rows: TransactionRow[]; count: number }> {
  const raw: Record<string, unknown> = {
    page: options?.page ?? 1,
    pageSize: options?.pageSize ?? 50,
  }
  for (const key of ['search', 'type', 'status', 'from', 'to'] as const) {
    const value = options?.[key]
    if (value !== undefined && value !== '' && value !== 'all') raw[key] = value
  }
  const query = listTransactionsQuery.parse(raw)
  const params = new URLSearchParams(
    Object.entries(query).map(([key, value]) => [key, String(value)]),
  )

  const response = await send(`?${params.toString()}`, { method: 'GET' })
  if (!response.ok) await throwForStatus(response)
  const parsed = transactionListEnvelope.parse(await response.json())
  return { rows: parsed.data.items.map(itemToRow), count: parsed.data.total }
}

/** Pagina até esgotar o total (teto de 100 por página no contrato v1). */
export async function listAllTransactions(): Promise<TransactionRow[]> {
  const rows: TransactionRow[] = []
  const pageSize = 100
  for (let page = 1; ; page += 1) {
    const batch = await listTransactions({ page, pageSize })
    rows.push(...batch.rows)
    if (rows.length >= batch.count || batch.rows.length === 0) return rows
  }
}

export async function createTransaction(input: TransactionCreate): Promise<TransactionRow> {
  const body = createTransactionRequest.parse({
    accountId: input.account_id,
    amountCents: input.amount_cents,
    type: input.type === 'income' ? 'income' : 'expense',
    description: nonEmptyDescription(input.description),
    categoryId: input.category_id ?? null,
    date: input.date,
  })
  const response = await send('', { method: 'POST', body })
  if (!response.ok) await throwForStatus(response)
  return itemToRow(transactionEnvelope.parse(await response.json()).data)
}

export async function updateTransaction(id: string, patch: TransactionUpdate): Promise<TransactionRow> {
  const body: Record<string, unknown> = {}
  if (patch.account_id !== undefined) body.accountId = patch.account_id
  if (patch.amount_cents !== undefined) body.amountCents = patch.amount_cents
  if (patch.type !== undefined) body.type = patch.type === 'income' ? 'income' : 'expense'
  if (patch.category_id !== undefined) body.categoryId = patch.category_id
  if (patch.date !== undefined) body.date = patch.date
  const description = nonEmptyDescription(patch.description)
  if (description !== undefined) body.description = description
  const request = updateTransactionRequest.parse(body)
  const response = await send(`/${encodeURIComponent(id)}`, { method: 'PATCH', body: request })
  if (!response.ok) await throwForStatus(response)
  return itemToRow(transactionEnvelope.parse(await response.json()).data)
}

export async function deleteTransaction(id: string): Promise<void> {
  const response = await send(`/${encodeURIComponent(id)}`, { method: 'DELETE' })
  if (!response.ok) await throwForStatus(response)
}

export async function setTransactionReconciled(id: string, reconciled: boolean): Promise<TransactionRow> {
  const body = setTransactionReconciledRequest.parse({ reconciled })
  const response = await send(`/${encodeURIComponent(id)}/reconciled`, { method: 'PATCH', body })
  if (!response.ok) await throwForStatus(response)
  return itemToRow(transactionEnvelope.parse(await response.json()).data)
}

/** `POST /transactions/transfer` — servidor gera splitGroupId e garante atomicidade. */
export async function transferInternal(
  sourceAccountId: string,
  targetAccountId: string,
  amountCents: number,
  description: string,
  date: string,
): Promise<InternalTransferResult> {
  if (!UUID_RE.test(sourceAccountId) || !UUID_RE.test(targetAccountId)) {
    throw new Error('invalid-account-id')
  }
  if (sourceAccountId === targetAccountId) throw new Error('transfer-same-account')
  if (!Number.isInteger(amountCents) || amountCents <= 0) throw new Error('transfer-invalid-amount')
  if (!DATE_RE.test(date)) throw new Error('transfer-invalid-date')

  const body = transferRequest.parse({
    sourceAccountId,
    targetAccountId,
    amountCents,
    description: nonEmptyDescription(description),
    date,
  })
  const response = await send('/transfer', { method: 'POST', body })
  if (!response.ok) await throwForStatus(response)
  const { outId, inId, splitGroupId } = transferEnvelope.parse(await response.json()).data
  const desc = description?.trim() ?? ''
  return {
    outRow: transferRow(outId, sourceAccountId, 'expense', amountCents, desc, date, splitGroupId),
    inRow: transferRow(inId, targetAccountId, 'income', amountCents, desc, date, splitGroupId),
    splitGroupId,
  }
}
