import type {
  CardTransactionItem,
  CreditCardItem,
  InvoiceItem,
  UpdateCreditCardRequest,
} from '@/contract/v1'
import {
  createCardPurchaseHttp,
  createCreditCardHttp,
  createInstallmentsHttp,
  createInvoiceHttp,
  deleteCreditCardHttp,
  listCreditCardsHttp,
  listInvoicesHttp,
  payInvoiceHttp,
  recalcInvoiceHttp,
  setDefaultCardHttp,
  updateCreditCardHttp,
  CategoryTenantMismatchError,
  InvoiceTenantMismatchError,
  PurchaseInvoicePaidError,
} from './cards.http'
import {
  creditCardSchemaIdentity,
  creditCardUpdateSchema,
  type CreditCardInput,
  type CreditCardUpdateInput,
  type CreditCardView,
} from '../model/credit-card'
import { routeInvoice } from '../model/invoice-routing'

// Fachada de cartões: assinaturas e classes de erro preservadas para a tela.
// Toda operação delegada a `cards.http.ts` (fetchWithAuth + contrato v1).
// Dono, total e quitação são decididos no servidor — o cliente nunca envia
// total_cents/paid_cents/paid_at/status.

export {
  AccountNotFoundError,
  CardHasHistoryError,
  CardNotFoundError,
  CardsConflictError,
  CardsFieldError,
  CategoryTenantMismatchError,
  InvoiceAlreadyPaidError,
  InvoiceCardMismatchError,
  InvoiceNotFoundError,
  InvoiceNothingToPayError,
  InvoicePaidLockedError,
  InvoiceTenantMismatchError,
  PlanHasHistoryError,
  PurchaseInvoicePaidError,
} from './cards.http'

// Formato de leitura legado (snake_case) consumido por View/store/hooks.
// shortcut: `user_id`/carimbos não vêm no envelope v1 e não são lidos pela
// tela; manter vazios evita inventar identidade. Rever se a View passar a
// precisar de algum desses campos.
export interface CreditCardRow {
  id: string
  user_id: string
  tenant_id: string | null
  account_id: string
  name: string
  limit_cents: number
  closing_day: number
  due_day: number
  last4: string | null
  holder_name: string | null
  expiry_mm_aa: string | null
  theme: string | null
  is_default: boolean
  created_at: string
  updated_at: string
}

export interface InvoiceRow {
  id: string
  user_id: string
  credit_card_id: string
  period_start: string
  period_end: string
  due_date: string
  status: string
  total_cents: number
  paid_cents: number
  paid_at: string | null
  created_at: string
}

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

function creditCardItemToRow(item: CreditCardItem): CreditCardRow {
  return {
    id: item.id,
    user_id: '',
    tenant_id: null,
    account_id: item.accountId,
    name: item.name,
    limit_cents: item.limitCents,
    closing_day: item.closingDay,
    due_day: item.dueDay,
    last4: item.last4,
    holder_name: item.holderName,
    expiry_mm_aa: item.expiryMmAa,
    theme: item.theme,
    is_default: item.isDefault,
    created_at: '',
    updated_at: '',
  }
}

function invoiceItemToRow(item: InvoiceItem): InvoiceRow {
  return {
    id: item.id,
    user_id: '',
    credit_card_id: item.creditCardId,
    period_start: item.periodStart,
    period_end: item.periodEnd,
    due_date: item.dueDate,
    status: item.status,
    total_cents: item.totalCents,
    paid_cents: item.paidCents,
    paid_at: item.paidAt,
    created_at: '',
  }
}

function cardTransactionItemToRow(item: CardTransactionItem): TransactionRow {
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
    reconciled: false,
    split_group_id: null,
    transfer_destination_account_id: null,
    type: item.type,
    updated_at: '',
  }
}

export async function listCreditCards(): Promise<CreditCardRow[]> {
  return (await listCreditCardsHttp()).map(creditCardItemToRow)
}

export async function createCreditCard(input: CreditCardInput): Promise<CreditCardRow> {
  const parsed = creditCardSchemaIdentity.parse(input)
  return creditCardItemToRow(
    await createCreditCardHttp({
      accountId: parsed.account_id,
      name: parsed.name,
      limitCents: parsed.limit_cents,
      closingDay: parsed.closing_day,
      dueDay: parsed.due_day,
      last4: parsed.last4,
      holderName: parsed.holder_name,
      expiryMmAa: parsed.expiry_mm_aa,
      theme: parsed.theme,
    }),
  )
}

export async function updateCreditCard(id: string, patch: CreditCardUpdateInput): Promise<CreditCardRow> {
  // brand é view-only: descartada antes do request, como na fachada legada.
  const { brand: _brand, ...rest } = creditCardUpdateSchema.parse(patch)
  void _brand
  const body: UpdateCreditCardRequest = {}
  if (rest.name !== undefined) body.name = rest.name
  if (rest.account_id !== undefined) body.accountId = rest.account_id
  if (rest.limit_cents !== undefined) body.limitCents = rest.limit_cents
  if (rest.closing_day !== undefined) body.closingDay = rest.closing_day
  if (rest.due_day !== undefined) body.dueDay = rest.due_day
  return creditCardItemToRow(await updateCreditCardHttp(id, body))
}

export async function deleteCreditCard(id: string): Promise<void> {
  await deleteCreditCardHttp(id)
}

export async function setDefaultCard(id: string): Promise<void> {
  await setDefaultCardHttp(id)
}

export async function listInvoicesByCard(cardId: string): Promise<InvoiceRow[]> {
  return (await listInvoicesHttp(cardId)).map(invoiceItemToRow)
}

export interface PayInvoiceInput {
  invoiceId: string
  accountId: string
  // YYYY-MM-DD em dia civil local (D-04); valor calculado no servidor.
  date: string
}

export async function payInvoice(input: PayInvoiceInput): Promise<string> {
  const result = await payInvoiceHttp(input.invoiceId, {
    accountId: input.accountId,
    date: input.date,
  })
  return result.transferId
}

export type PurchaseCard = Pick<CreditCardRow, 'id' | 'account_id' | 'closing_day' | 'due_day'>

export function creditCardViewToPurchaseCard(card: CreditCardView | PurchaseCard): PurchaseCard {
  if ('closing_day' in card) {
    return {
      id: card.id,
      account_id: card.account_id,
      closing_day: card.closing_day,
      due_day: card.due_day,
    }
  }
  return {
    id: card.id,
    account_id: card.accountId,
    closing_day: card.closingDay,
    due_day: card.dueDay,
  }
}

export interface CardPurchaseInput {
  description: string
  totalCents: number
  date: string
  categoryId?: string | null
  /** Fora da UI: alocação retroativa explícita; validada contra o cartão. */
  targetInvoiceId?: string | null
  competenceNote?: string | null
}

export interface InstallmentPurchaseInput {
  description: string
  totalCents: number
  count: number
  firstDate: string
  categoryId?: string | null
  competenceNote?: string | null
}

function assertISODate(value: string): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('data deve ser YYYY-MM-DD')
}

function assertPurchaseInput(description: string, totalCents: number): void {
  if (description.trim() === '') throw new Error('description obrigatória')
  if (!Number.isInteger(totalCents) || totalCents < 0) {
    throw new Error('total deve ser inteiro >= 0 em cents (sem float)')
  }
}

// Posse de categoria é validada na borda Nest antes de provisionar fatura
// (RF-06). Assinatura preservada; nenhuma consulta local de tenant.
export async function assertCategoryBelongsToTenant(
  _categoryId: string | null | undefined,
  _userId: string,
): Promise<void> {}

export function mapInvoiceGuardError(error: unknown, invoiceId: string): Error {
  if (!(error instanceof Error)) return new Error(String(error))
  if (error.message === 'invoice-paid-locked') return new PurchaseInvoicePaidError(invoiceId)
  if (error.message === 'invoice-tenant-mismatch') return new InvoiceTenantMismatchError()
  if (error.message === 'category-tenant-mismatch') return new CategoryTenantMismatchError()
  return error
}

export async function getInvoiceById(invoiceId: string, userId: string): Promise<InvoiceRow | null> {
  void userId
  const invoice = (await listInvoicesHttp()).find((item) => item.id === invoiceId)
  return invoice ? invoiceItemToRow(invoice) : null
}

// Fatura lazy: reaproveita o ciclo existente; nunca upsert e nunca reescreve
// uma fatura paga. Concorrência resolvida pela UNIQUE(card,period_start).
export async function ensureInvoiceForPurchase(
  card: Pick<CreditCardRow, 'id' | 'closing_day' | 'due_day'>,
  purchaseDate: string,
): Promise<InvoiceRow> {
  const cycle = routeInvoice(purchaseDate, card.closing_day, card.due_day)
  const existing = (await listInvoicesHttp(card.id)).find(
    (item) => item.periodStart === cycle.period_start,
  )
  if (existing) return invoiceItemToRow(existing)
  return invoiceItemToRow(
    await createInvoiceHttp({
      creditCardId: card.id,
      periodStart: cycle.period_start,
      periodEnd: cycle.period_end,
      dueDate: cycle.due_date,
    }),
  )
}

export async function recalcInvoiceTotal(invoiceId: string): Promise<number> {
  const total = await recalcInvoiceHttp(invoiceId)
  if (!Number.isSafeInteger(total) || total < 0) {
    throw new Error('total deve ser inteiro >= 0 em cents (sem float)')
  }
  return total
}

export async function createCardPurchase(
  card: CreditCardView | PurchaseCard,
  input: CardPurchaseInput,
): Promise<TransactionRow> {
  assertPurchaseInput(input.description, input.totalCents)
  assertISODate(input.date)
  const purchaseCard = creditCardViewToPurchaseCard(card)
  return cardTransactionItemToRow(
    await createCardPurchaseHttp({
      cardId: purchaseCard.id,
      description: input.description,
      totalCents: input.totalCents,
      date: input.date,
      ...(input.categoryId ? { categoryId: input.categoryId } : {}),
      ...(input.targetInvoiceId ? { targetInvoiceId: input.targetInvoiceId } : {}),
      ...(input.competenceNote ? { competenceNote: input.competenceNote } : {}),
    }),
  )
}

export async function createInstallmentPurchase(
  card: CreditCardView | PurchaseCard,
  input: InstallmentPurchaseInput,
): Promise<{ planId: string; rows: TransactionRow[] }> {
  assertPurchaseInput(input.description, input.totalCents)
  assertISODate(input.firstDate)
  const purchaseCard = creditCardViewToPurchaseCard(card)
  const result = await createInstallmentsHttp({
    cardId: purchaseCard.id,
    description: input.description,
    totalCents: input.totalCents,
    count: input.count,
    firstDate: input.firstDate,
    ...(input.categoryId ? { categoryId: input.categoryId } : {}),
    ...(input.competenceNote ? { competenceNote: input.competenceNote } : {}),
  })
  return { planId: result.planId, rows: result.rows.map(cardTransactionItemToRow) }
}
