import { supabase } from '@/lib/supabase'
import type { Database } from '@/types/supabase'
import {
  accountEnvelope,
  accountListEnvelope,
  accountWriteConflictEnvelope,
  createAccountRequest,
  fieldErrorEnvelopeSchema,
  updateAccountRequest,
  type AccountItem,
  type CreateAccountRequest,
  type UpdateAccountRequest,
} from '@/contract/v1'
import { authorizationHeader, onUnauthorized } from '@/session/session'
import {
  deltasForAccount,
  recalcAccountBalance,
  type TxDeltaRow,
} from '../model/account'

export type AccountRow = Database['public']['Tables']['accounts']['Row']

export interface AccountCreate {
  name: string
  type: string
  initial_balance_cents: number
  color?: string | null
  // RF-06 — campos do template BankAccountsView.
  institution?: string | null
  agency?: string | null
  account_number?: string | null
  account_digit?: string | null
  is_default?: boolean
  connection_status?: string
}

// ADR-001 RF-03 — a promoção migrada fala com o endpoint Nest do app dono.
// `session.ts` expõe `authorizationHeader`/`onUnauthorized`, mas mantém
// `API_BASE` privado; espelhamos a mesma resolução (env → dev :3001 →
// same-origin) até existir um helper compartilhado fora desta fatia.
const API_BASE =
  (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ??
  (import.meta.env.DEV ? 'http://localhost:3001' : '')
const ACCOUNTS_URL = `${API_BASE}/accounts`

type HttpResponse = Response

async function sendAccounts(path: string, init: RequestInit): Promise<HttpResponse> {
  const authorization = authorizationHeader()
  const headers: Record<string, string> = {
    ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(authorization ? { Authorization: authorization } : {}),
  }
  const response = await fetch(`${ACCOUNTS_URL}${path}`, {
    ...init,
    headers,
    credentials: 'omit',
  })
  if (response.status === 401) {
    onUnauthorized()
    throw new Error('unauthenticated')
  }
  return response
}

function errorForStatus(status: number, body: unknown): Error {
  if (status === 400) {
    const parsed = fieldErrorEnvelopeSchema.safeParse(body)
    return new Error(parsed.success ? `invalid-field:${parsed.data.field}` : 'invalid-field')
  }
  if (status === 404) return new Error('account-not-found')
  if (status === 409) {
    const parsed = accountWriteConflictEnvelope.safeParse(body)
    if (parsed.success && parsed.data.error === 'account-has-history') {
      return new AccountHasHistoryError()
    }
    return new Error('account-conflict')
  }
  return new Error(`accounts-failed:${status}`)
}

function itemToRow(item: AccountItem): AccountRow {
  return {
    id: item.id,
    user_id: '',
    tenant_id: null,
    name: item.name,
    type: item.type,
    initial_balance_cents: item.initialBalanceCents,
    current_balance_cents: item.currentBalanceCents,
    color: item.color,
    institution: item.institution,
    agency: item.agency,
    account_number: item.accountNumber,
    account_digit: item.accountDigit,
    is_default: item.isDefault,
    connection_status: item.connectionStatus,
    created_at: '',
    updated_at: '',
  } as unknown as AccountRow
}

// FE-20 — service contas via supabase-js (único client).
// Nunca escreve current_balance a partir de input: seed = initial (Σ=0) ou recalc.

export async function listAccounts(): Promise<AccountRow[]> {
  const response = await sendAccounts('', { method: 'GET' })
  if (!response.ok) throw errorForStatus(response.status, await response.json().catch(() => null))
  return accountListEnvelope.parse(await response.json()).data.map(itemToRow)
}

export async function createAccount(input: AccountCreate): Promise<AccountRow> {
  const body: Record<string, unknown> = {
    name: input.name,
    type: input.type,
    initialBalanceCents: input.initial_balance_cents,
    color: input.color ?? null,
    institution: input.institution ?? null,
    agency: input.agency ?? null,
    accountNumber: input.account_number ?? null,
    accountDigit: input.account_digit ?? null,
    isDefault: input.is_default ?? false,
    connectionStatus: input.connection_status ?? 'manual',
  }
  const request: CreateAccountRequest = createAccountRequest.parse(body)
  const response = await sendAccounts('', {
    method: 'POST',
    body: JSON.stringify(request),
  })
  if (!response.ok) throw errorForStatus(response.status, await response.json().catch(() => null))
  return itemToRow(accountEnvelope.parse(await response.json()).data)
}

export interface AccountUpdate {
  name: string
  type: string
  institution?: string | null
  agency?: string | null
  account_number?: string | null
  account_digit?: string | null
}

// Saldo projetado negativo (despesas > inicial): aborta ANTES de qualquer
// escrita. A UI traduz `accounts.balanceError`.
export class AccountNegativeBalanceError extends Error {
  constructor() {
    super('account-negative-balance')
    this.name = 'AccountNegativeBalanceError'
  }
}

function assertNonNegative(balance: number): number {
  if (balance < 0) throw new AccountNegativeBalanceError()
  return balance
}

export async function updateAccount(id: string, patch: AccountUpdate): Promise<AccountRow> {
  const body: Record<string, unknown> = {}
  if (patch.name !== undefined) body.name = patch.name
  if (patch.type !== undefined) body.type = patch.type
  if (patch.institution !== undefined) body.institution = patch.institution
  if (patch.agency !== undefined) body.agency = patch.agency
  if (patch.account_number !== undefined) body.accountNumber = patch.account_number
  if (patch.account_digit !== undefined) body.accountDigit = patch.account_digit
  const request: UpdateAccountRequest = updateAccountRequest.parse(body)
  const response = await sendAccounts(`/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(request),
  })
  if (!response.ok) throw errorForStatus(response.status, await response.json().catch(() => null))
  return itemToRow(accountEnvelope.parse(await response.json()).data)
}

// 0016 — o banco recusa a exclusão quando a cascata orfanaria compras de cartão
// (`account-has-history`) ou quando o cartão da conta tem histórico
// (`card-has-history`). A mensagem crua nunca chega à UI.
export class AccountHasHistoryError extends Error {
  constructor() {
    super('account-has-history')
    this.name = 'AccountHasHistoryError'
  }
}


export async function deleteAccount(id: string): Promise<void> {
  const response = await sendAccounts(`/${encodeURIComponent(id)}`, { method: 'DELETE' })
  if (response.ok) return
  throw errorForStatus(response.status, await response.json().catch(() => null))
}

interface TxRow {
  account_id: string
  amount_cents: number
  // BG-52/D3 — fonte única de direção: transactions.type (categories sai do select).
  type: string
  is_transfer: boolean
  transfer_destination_account_id: string | null
  // MOD-07 / F2 — compra de cartão identificada pelo invoice_id.
  invoice_id: string | null
  // BG-55/D6 — filtro de saldo por data (só Concluída soma).
  date: string
}

function toDeltaRow(t: TxRow): TxDeltaRow {
  return {
    account_id: t.account_id,
    amount_cents: t.amount_cents,
    type: t.type === 'income' ? 'income' : 'expense',
    is_transfer: t.is_transfer,
    transfer_destination_account_id: t.transfer_destination_account_id,
    invoice_id: t.invoice_id,
    date: t.date,
  }
}

// Fonte-verdade = initial + Σ (ADR-004). Leitura pura: nenhuma escrita.
// BG-55/D6: só Concluída (date <= asOf, default hoje local) soma; D7: exige sessão
// (nunca recalc sem userId) e escopa tudo por user_id além do RLS.
export async function computeAccountBalance(accountId: string, asOf?: string): Promise<number> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(accountId)) {
    throw new Error('invalid-account-id')
  }
  const { data: user } = await supabase.auth.getUser()
  const userId = user?.user?.id
  if (!userId) throw new Error('unauthenticated')
  const { data: acc, error: accErr } = await supabase
    .from('accounts')
    .select('id, initial_balance_cents')
    .eq('id', accountId)
    .eq('user_id', userId)
    .single()
  if (accErr) throw accErr
  const { data: txs, error: txErr } = await supabase
    .from('transactions')
    .select('account_id, amount_cents, type, is_transfer, transfer_destination_account_id, invoice_id, date')
    .eq('user_id', userId)
    .or(`account_id.eq.${accountId},transfer_destination_account_id.eq.${accountId}`)
  if (txErr) throw txErr
  const rows = ((txs ?? []) as unknown as TxRow[]).map(toDeltaRow)
  return recalcAccountBalance(
    (acc as { initial_balance_cents: number }).initial_balance_cents,
    deltasForAccount(rows, accountId, asOf),
  )
}

async function writeAccountBalance(accountId: string, userId: string, balance: number): Promise<void> {
  const { error } = await supabase
    .from('accounts')
    .update({ current_balance_cents: balance })
    .eq('id', accountId)
    .eq('user_id', userId)
  if (error) throw error
}

// Único escritor de current_balance. Nunca persiste saldo negativo.
export async function recalcAccount(accountId: string, asOf?: string): Promise<number> {
  const balance = assertNonNegative(await computeAccountBalance(accountId, asOf))
  const { data: user } = await supabase.auth.getUser()
  const userId = user?.user?.id
  if (!userId) throw new Error('unauthenticated')
  await writeAccountBalance(accountId, userId, balance)
  return balance
}
