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
import { fetchWithAuth } from '@/session/session'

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
// Auth via `fetchWithAuth` (Bearer + 1 retry em 401 + limpeza); `API_BASE`
// segue espelhado (env → dev :3001 → same-origin) até existir um helper
// compartilhado fora desta fatia.
const API_BASE =
  (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ??
  (import.meta.env.DEV ? 'http://localhost:3001' : '')
const ACCOUNTS_URL = `${API_BASE}/accounts`

type HttpResponse = Response

async function sendAccounts(path: string, init: RequestInit): Promise<HttpResponse> {
  const response = await fetchWithAuth(`${ACCOUNTS_URL}${path}`, {
    ...init,
    headers: {
      ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...((init.headers as Record<string, string> | undefined) ?? {}),
    },
  })
  if (response.status === 401) throw new Error('unauthenticated')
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
