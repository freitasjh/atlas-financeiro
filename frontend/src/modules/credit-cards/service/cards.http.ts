import {
  cardPurchaseRequest,
  cardTransactionEnvelope,
  cardsErrorEnvelope,
  createCreditCardRequest,
  createInvoiceRequest,
  creditCardEnvelope,
  creditCardListEnvelope,
  fieldErrorEnvelopeSchema,
  installmentsEnvelope,
  installmentsRequest,
  invoiceEnvelope,
  invoiceListEnvelope,
  invoiceTotalEnvelope,
  listInvoicesQuery,
  payInvoiceEnvelope,
  payInvoiceRequest,
  setDefaultCardRequest,
  updateCreditCardRequest,
  type CardPurchaseRequest,
  type CardTransactionItem,
  type CardsError,
  type CreateCreditCardRequest,
  type CreateInvoiceRequest,
  type CreditCardItem,
  type InstallmentsRequest,
  type InvoiceItem,
  type PayInvoiceEnvelope,
  type PayInvoiceRequest,
  type UpdateCreditCardRequest,
} from '@/contract/v1'
import type { ZodType } from 'zod'
import { fetchWithAuth } from '@/session/session'

// RF-09 — única borda HTTP de cartões/faturas. Dono vem do token
// (`fetchWithAuth`); nenhum `user_id`/`sub`/`tenant_id` ou campo de fatura
// escrito pelo cliente. Toda resposta é validada pelo contrato v1 congelado.

const API_BASE =
  (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ??
  (import.meta.env.DEV ? 'http://localhost:3001' : '')
const CARDS_URL = `${API_BASE}/credit-cards`
const INVOICES_URL = `${API_BASE}/invoices`

// Classes nomeadas preservadas da fachada legada (mesmo `name`/`message`).
export class CardHasHistoryError extends Error {
  constructor() {
    super('card-has-history')
    this.name = 'CardHasHistoryError'
  }
}
export class CardNotFoundError extends Error {
  constructor() {
    super('card-not-found')
    this.name = 'CardNotFoundError'
  }
}
export class InvoiceNotFoundError extends Error {
  constructor() {
    super('invoice-not-found')
    this.name = 'InvoiceNotFoundError'
  }
}
export class InvoiceAlreadyPaidError extends Error {
  constructor() {
    super('invoice-already-paid')
    this.name = 'InvoiceAlreadyPaidError'
  }
}
export class InvoiceNothingToPayError extends Error {
  constructor() {
    super('invoice-nothing-to-pay')
    this.name = 'InvoiceNothingToPayError'
  }
}
export class InvoiceTenantMismatchError extends Error {
  constructor() {
    super('invoice-tenant-mismatch')
    this.name = 'InvoiceTenantMismatchError'
  }
}
export class InvoicePaidLockedError extends Error {
  constructor() {
    super('invoice-paid-locked')
    this.name = 'InvoicePaidLockedError'
  }
}
export class AccountNotFoundError extends Error {
  constructor() {
    super('account-not-found')
    this.name = 'AccountNotFoundError'
  }
}
export class CategoryTenantMismatchError extends Error {
  constructor() {
    super('category-tenant-mismatch')
    this.name = 'CategoryTenantMismatchError'
  }
}
export class InvoiceCardMismatchError extends Error {
  constructor() {
    super('invoice-card-mismatch')
    this.name = 'InvoiceCardMismatchError'
  }
}
export class PlanHasHistoryError extends Error {
  constructor() {
    super('plan-has-history')
    this.name = 'PlanHasHistoryError'
  }
}
export class PurchaseInvoicePaidError extends Error {
  readonly invoiceId: string

  constructor(invoiceId: string) {
    super('invoice-already-paid')
    this.name = 'PurchaseInvoicePaidError'
    this.invoiceId = invoiceId
  }
}
/** Conflitos do contrato sem classe legada dedicada — nome, sem corpo cru. */
export class CardsConflictError extends Error {
  readonly code: CardsError

  constructor(code: CardsError) {
    super(code)
    this.name = 'CardsConflictError'
    this.code = code
  }
}
/** 400 do contrato: nomeia o campo rejeitado sem repetir a mensagem crua. */
export class CardsFieldError extends Error {
  readonly field: string

  constructor(field: string) {
    super(`invalid-field:${field}`)
    this.name = 'CardsFieldError'
    this.field = field
  }
}

interface SendOptions {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  body?: unknown
}

interface ErrorContext {
  invoiceId?: string
}

async function send(path: string, options: SendOptions): Promise<Response> {
  const headers: Record<string, string> = {}
  if (options.body !== undefined) headers['Content-Type'] = 'application/json'
  return fetchWithAuth(`${path}`, {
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

function namedError(code: CardsError, context: ErrorContext): Error {
  switch (code) {
    case 'card-has-history':
      return new CardHasHistoryError()
    case 'card-not-found':
      return new CardNotFoundError()
    case 'invoice-not-found':
      return new InvoiceNotFoundError()
    case 'invoice-already-paid':
      return new InvoiceAlreadyPaidError()
    case 'invoice-nothing-to-pay':
      return new InvoiceNothingToPayError()
    case 'invoice-tenant-mismatch':
      return new InvoiceTenantMismatchError()
    case 'invoice-paid-locked':
      return new InvoicePaidLockedError()
    case 'account-not-found':
      return new AccountNotFoundError()
    case 'category-tenant-mismatch':
      return new CategoryTenantMismatchError()
    case 'invoice-card-mismatch':
      return new InvoiceCardMismatchError()
    case 'plan-has-history':
      return new PlanHasHistoryError()
    case 'purchase-invoice-paid':
      return new PurchaseInvoicePaidError(context.invoiceId ?? '')
    default:
      return new CardsConflictError(code)
  }
}

async function throwForStatus(response: Response, context: ErrorContext = {}): Promise<never> {
  if (response.status === 401) throw new Error('login-required')
  if (response.status === 400) {
    const parsed = fieldErrorEnvelopeSchema.safeParse(await safeJson(response))
    throw new CardsFieldError(parsed.success ? parsed.data.field : 'body')
  }
  if (response.status === 404 || response.status === 409) {
    const parsed = cardsErrorEnvelope.safeParse(await safeJson(response))
    if (parsed.success) throw namedError(parsed.data.error, context)
    throw new CardsConflictError('invoice-conflict')
  }
  throw new Error(`cards-failed:${response.status}`)
}

function parse<T>(schema: ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body)
  if (!result.success) throw new Error('invalid-envelope')
  return result.data
}

async function readEnvelope<T>(response: Response, schema: ZodType<T>): Promise<T> {
  return parse(schema, await safeJson(response))
}

export async function listCreditCardsHttp(): Promise<CreditCardItem[]> {
  const response = await send(`${CARDS_URL}`, { method: 'GET' })
  if (!response.ok) await throwForStatus(response)
  return (await readEnvelope(response, creditCardListEnvelope)).data
}

export async function createCreditCardHttp(input: CreateCreditCardRequest): Promise<CreditCardItem> {
  const response = await send(`${CARDS_URL}`, {
    method: 'POST',
    body: createCreditCardRequest.parse(input),
  })
  if (!response.ok) await throwForStatus(response)
  return (await readEnvelope(response, creditCardEnvelope)).data
}

export async function updateCreditCardHttp(
  id: string,
  patch: UpdateCreditCardRequest,
): Promise<CreditCardItem> {
  const response = await send(`${CARDS_URL}/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: updateCreditCardRequest.parse(patch),
  })
  if (!response.ok) await throwForStatus(response)
  return (await readEnvelope(response, creditCardEnvelope)).data
}

export async function deleteCreditCardHttp(id: string): Promise<void> {
  const response = await send(`${CARDS_URL}/${encodeURIComponent(id)}`, { method: 'DELETE' })
  if (!response.ok) await throwForStatus(response)
}

export async function setDefaultCardHttp(id: string): Promise<void> {
  const response = await send(`${CARDS_URL}/set-default`, {
    method: 'POST',
    body: setDefaultCardRequest.parse({ cardId: id }),
  })
  if (!response.ok) await throwForStatus(response)
}

export async function listInvoicesHttp(cardId?: string): Promise<InvoiceItem[]> {
  const query = listInvoicesQuery.parse(cardId ? { cardId } : {})
  const suffix = query.cardId ? `?cardId=${encodeURIComponent(query.cardId)}` : ''
  const response = await send(`${INVOICES_URL}${suffix}`, { method: 'GET' })
  if (!response.ok) await throwForStatus(response)
  return (await readEnvelope(response, invoiceListEnvelope)).data
}

export async function createInvoiceHttp(input: CreateInvoiceRequest): Promise<InvoiceItem> {
  const response = await send(`${INVOICES_URL}`, {
    method: 'POST',
    body: createInvoiceRequest.parse(input),
  })
  if (!response.ok) await throwForStatus(response)
  return (await readEnvelope(response, invoiceEnvelope)).data
}

export async function payInvoiceHttp(
  id: string,
  input: PayInvoiceRequest,
): Promise<PayInvoiceEnvelope['data']> {
  const response = await send(`${INVOICES_URL}/${encodeURIComponent(id)}/pay`, {
    method: 'POST',
    body: payInvoiceRequest.parse(input),
  })
  if (!response.ok) await throwForStatus(response, { invoiceId: id })
  return (await readEnvelope(response, payInvoiceEnvelope)).data
}

export async function recalcInvoiceHttp(id: string): Promise<number> {
  const response = await send(`${INVOICES_URL}/${encodeURIComponent(id)}/recalc`, { method: 'POST' })
  if (!response.ok) await throwForStatus(response, { invoiceId: id })
  const total = (await readEnvelope(response, invoiceTotalEnvelope)).data.totalCents
  if (!Number.isSafeInteger(total) || total < 0) throw new Error('invalid-envelope')
  return total
}

export async function createCardPurchaseHttp(
  input: CardPurchaseRequest,
): Promise<CardTransactionItem> {
  const parsed = cardPurchaseRequest.parse(input)
  const response = await send(`${CARDS_URL}/purchases`, { method: 'POST', body: parsed })
  if (!response.ok) await throwForStatus(response, { invoiceId: parsed.targetInvoiceId })
  return (await readEnvelope(response, cardTransactionEnvelope)).data
}

export async function createInstallmentsHttp(
  input: InstallmentsRequest,
): Promise<{ planId: string; rows: CardTransactionItem[] }> {
  const response = await send(`${CARDS_URL}/installments`, {
    method: 'POST',
    body: installmentsRequest.parse(input),
  })
  if (!response.ok) await throwForStatus(response)
  return (await readEnvelope(response, installmentsEnvelope)).data
}
