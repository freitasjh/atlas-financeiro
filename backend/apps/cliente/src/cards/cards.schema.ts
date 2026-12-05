import {
  bigint,
  boolean,
  date,
  integer,
  pgSchema,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

/**
 * Recorte Drizzle das tabelas do domínio `cards`. A DDL é da migration
 * versionada `008`; aqui só há declaração de colunas. `cliente.transactions`
 * aparece com as 2 colunas aditivas (`invoice_id`, `installment_number`) sem
 * readicionar `installment_plan_id` (já existe na `004:12`).
 */
const clienteSchema = pgSchema('cliente');

export const creditCards = clienteSchema.table('credit_cards', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull(),
  accountId: uuid('account_id').notNull(),
  name: text('name').notNull(),
  limitCents: bigint('limit_cents', { mode: 'number' }).notNull(),
  closingDay: integer('closing_day').notNull(),
  dueDay: integer('due_day').notNull(),
  last4: text('last4'),
  holderName: text('holder_name'),
  expiryMmAa: text('expiry_mm_aa'),
  theme: text('theme').notNull().default('platinum'),
  isDefault: boolean('is_default').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const invoices = clienteSchema.table('invoices', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull(),
  creditCardId: uuid('credit_card_id').notNull(),
  periodStart: date('period_start').notNull(),
  periodEnd: date('period_end').notNull(),
  dueDate: date('due_date').notNull(),
  status: text('status').notNull().default('open'),
  totalCents: bigint('total_cents', { mode: 'number' }).notNull().default(0),
  paidCents: bigint('paid_cents', { mode: 'number' }).notNull().default(0),
  paidAt: timestamp('paid_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const installmentPlans = clienteSchema.table('installment_plans', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull(),
  description: text('description').notNull().default(''),
  totalAmountCents: bigint('total_amount_cents', { mode: 'number' }).notNull(),
  totalInstallments: integer('total_installments').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const cardTransactions = clienteSchema.table('transactions', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull(),
  accountId: uuid('account_id').notNull(),
  categoryId: uuid('category_id'),
  installmentPlanId: uuid('installment_plan_id'),
  invoiceId: uuid('invoice_id'),
  installmentNumber: integer('installment_number'),
  amountCents: bigint('amount_cents', { mode: 'number' }).notNull(),
  type: text('type').notNull(),
  description: text('description').notNull().default(''),
  date: date('date').notNull(),
  isTransfer: boolean('is_transfer').notNull().default(false),
  reconciled: boolean('reconciled').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const CARD_COLUMNS = {
  id: creditCards.id,
  name: creditCards.name,
  accountId: creditCards.accountId,
  limitCents: creditCards.limitCents,
  closingDay: creditCards.closingDay,
  dueDay: creditCards.dueDay,
  last4: creditCards.last4,
  holderName: creditCards.holderName,
  expiryMmAa: creditCards.expiryMmAa,
  theme: creditCards.theme,
  isDefault: creditCards.isDefault,
} as const;

export const INVOICE_COLUMNS = {
  id: invoices.id,
  creditCardId: invoices.creditCardId,
  periodStart: invoices.periodStart,
  periodEnd: invoices.periodEnd,
  dueDate: invoices.dueDate,
  status: invoices.status,
  totalCents: invoices.totalCents,
  paidCents: invoices.paidCents,
  paidAt: invoices.paidAt,
} as const;

export const TRANSACTION_COLUMNS = {
  id: cardTransactions.id,
  accountId: cardTransactions.accountId,
  invoiceId: cardTransactions.invoiceId,
  categoryId: cardTransactions.categoryId,
  installmentPlanId: cardTransactions.installmentPlanId,
  installmentNumber: cardTransactions.installmentNumber,
  amountCents: cardTransactions.amountCents,
  type: cardTransactions.type,
  description: cardTransactions.description,
  date: cardTransactions.date,
  isTransfer: cardTransactions.isTransfer,
} as const;

