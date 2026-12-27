import { z } from 'zod';

/**
 * v1 congelado (ADR-001 §3 / SPEC §9.2).
 * Somente formas de dados — nenhum objeto de infraestrutura é transportado.
 * Mudança incompatível ⇒ novo diretório v2, nunca edição aqui.
 */

export const healthStatusSchema = z.strictObject({
  status: z.enum(['ok', 'degraded']),
  db: z.enum(['up', 'down']),
  context: z.enum(['cliente', 'control-plane']),
});

export const healthEnvelopeSchema = z.strictObject({
  version: z.literal('v1'),
  data: healthStatusSchema,
});

export const fieldErrorEnvelopeSchema = z.strictObject({
  version: z.literal('v1'),
  field: z.string().min(1),
  message: z.string().min(1),
});

export type HealthStatus = z.infer<typeof healthStatusSchema>;
export type HealthEnvelope = z.infer<typeof healthEnvelopeSchema>;
export type FieldErrorEnvelope = z.infer<typeof fieldErrorEnvelopeSchema>;

// AUTH-03: acréscimos v1. Nenhum schema acima é editado; quebra ⇒ v2.
export const loginRequest = z.strictObject({
  email: z.email(),
  password: z.string().min(12),
});

export const refreshRequest = z.strictObject({
  refreshToken: z.string().min(1),
});

const sessionTokensSchema = z.strictObject({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
  expiresIn: z.number().int().positive(),
});

export const loginResponse = z.strictObject({
  version: z.literal('v1'),
  data: sessionTokensSchema,
});

export const refreshResponse = z.strictObject({
  version: z.literal('v1'),
  data: sessionTokensSchema,
});

// Derivado do golden AUTH-01 (admin): zero campo acrescentado, inclusive version.
export const checkResponse = z.strictObject({
  authorized: z.literal(true),
  context: z.literal('cliente'),
  role: z.string().min(1),
});

// ACCOUNTS (ADR-001 RF-02/RF-03): acréscimo aditivo ao v1. O dono NUNCA vem
// do payload — só accountId é aceito. Sucesso = 204 sem corpo (z.void()).
export const setDefaultAccountRequest = z.strictObject({
  accountId: z.uuid(),
});

export const setDefaultAccountResponse = z.void();

// CATEGORIES (ADR-001 RF-03/RF-04/RF-10): acréscimo aditivo ao v1. O dono
// NUNCA vem do payload; `user_id`/`tenant_id`/`parent_id`/`is_system` caem no
// `strictObject` (400 nomeando o campo). Modelo plano: sem `parent_id`.
export const categoryTypeSchema = z.enum(['income', 'expense']);

export const categoryResponse = z.strictObject({
  id: z.uuid(),
  name: z.string().trim().min(1).max(120),
  type: categoryTypeSchema,
  color: z.string().trim().max(32).nullable(),
  usageCount: z.number().int().nonnegative(),
});

export const categoryEnvelope = z.strictObject({
  version: z.literal('v1'),
  data: categoryResponse,
});

export const categoryListEnvelope = z.strictObject({
  version: z.literal('v1'),
  data: z.array(categoryResponse),
});

export const categoryUsageEnvelope = z.strictObject({
  version: z.literal('v1'),
  data: z.strictObject({ usageCount: z.number().int().nonnegative() }),
});

export const createCategoryRequest = z.strictObject({
  name: z.string().trim().min(1).max(120),
  type: categoryTypeSchema,
  color: z.string().trim().max(32).nullish(),
});

export const updateCategoryRequest = z.strictObject({
  name: z.string().trim().min(1).max(120).optional(),
  type: categoryTypeSchema.optional(),
  color: z.string().trim().max(32).nullish().optional(),
});

export const categoryInUseEnvelope = z.strictObject({
  version: z.literal('v1'),
  error: z.literal('category-in-use'),
  usageCount: z.number().int().positive(),
});

// TRANSACTIONS (ADR-001 §3): acréscimo aditivo. Dono NUNCA vem do payload.
export const transactionTypeSchema = z.enum(['income', 'expense']);
export const transactionStatusSchema = z.enum(['posted', 'pending', 'reconciled']);

export const listTransactionsQuery = z.strictObject({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
  type: transactionTypeSchema.optional(),
  status: transactionStatusSchema.optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  search: z.string().trim().max(240).optional(),
});

export const transactionItem = z.strictObject({
  id: z.uuid(),
  accountId: z.uuid(),
  categoryId: z.uuid().nullable(),
  installmentPlanId: z.uuid().nullable(),
  // Acréscimo aditivo de leitura: vínculo com a fatura e ordem da parcela.
  // `008` gravou as duas colunas; linha sem fatura/devolução tem `null`.
  invoiceId: z.uuid().nullable(),
  installmentNumber: z.number().int().positive().nullable(),
  amountCents: z.number().int().nonnegative(),
  type: transactionTypeSchema,
  description: z.string(),
  date: z.iso.date(),
  isTransfer: z.boolean(),
  reconciled: z.boolean(),
  status: transactionStatusSchema,
});

export const transactionListEnvelope = z.strictObject({
  version: z.literal('v1'),
  data: z.strictObject({
    items: z.array(transactionItem),
    total: z.number().int().nonnegative(),
    page: z.number().int().positive(),
    pageSize: z.number().int().positive(),
  }),
});

export const transactionsUsageQuery = z.strictObject({
  categoryIds: z.string().min(1),
});

export const transactionUsageEnvelope = z.strictObject({
  version: z.literal('v1'),
  data: z.strictObject({
    usage: z.array(
      z.strictObject({
        categoryId: z.uuid(),
        usageCount: z.number().int().nonnegative(),
      }),
    ),
  }),
});

export type LoginRequest = z.infer<typeof loginRequest>;
export type RefreshRequest = z.infer<typeof refreshRequest>;
export type LoginResponse = z.infer<typeof loginResponse>;
export type RefreshResponse = z.infer<typeof refreshResponse>;
export type CheckResponse = z.infer<typeof checkResponse>;
export type SetDefaultAccountRequest = z.infer<typeof setDefaultAccountRequest>;
export type SetDefaultAccountResponse = z.infer<typeof setDefaultAccountResponse>;
export type CategoryType = z.infer<typeof categoryTypeSchema>;
export type CategoryResponse = z.infer<typeof categoryResponse>;
export type CategoryEnvelope = z.infer<typeof categoryEnvelope>;
export type CategoryListEnvelope = z.infer<typeof categoryListEnvelope>;
export type CategoryUsageEnvelope = z.infer<typeof categoryUsageEnvelope>;
export type CreateCategoryRequest = z.infer<typeof createCategoryRequest>;
export type UpdateCategoryRequest = z.infer<typeof updateCategoryRequest>;
export type CategoryInUseEnvelope = z.infer<typeof categoryInUseEnvelope>;
export type TransactionType = z.infer<typeof transactionTypeSchema>;
export type TransactionStatus = z.infer<typeof transactionStatusSchema>;
export type ListTransactionsQuery = z.infer<typeof listTransactionsQuery>;
export type TransactionItem = z.infer<typeof transactionItem>;
export type TransactionListEnvelope = z.infer<typeof transactionListEnvelope>;
export type TransactionsUsageQuery = z.infer<typeof transactionsUsageQuery>;
export type TransactionUsageEnvelope = z.infer<typeof transactionUsageEnvelope>;

// TRANSACTIONS ESCRITA (ADR-001 §3 / SPEC §5.4): acréscimo ADITIVO ao v1.
// Dono/transferência/fatura/plano/`reconciled` (create/update) NUNCA entram no
// payload — caem no `strictObject` com 400 nomeando o campo.
export const createTransactionRequest = z.strictObject({
  accountId: z.uuid(),
  categoryId: z.uuid().nullish(),
  amountCents: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  type: transactionTypeSchema,
  description: z.string().trim().min(1).max(240).optional(),
  date: z.iso.date(),
});

export const updateTransactionRequest = z
  .strictObject({
    accountId: z.uuid().optional(),
    categoryId: z.uuid().nullish().optional(),
    amountCents: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional(),
    type: transactionTypeSchema.optional(),
    description: z.string().trim().min(1).max(240).optional(),
    date: z.iso.date().optional(),
  })
  .refine((body) => Object.keys(body).length > 0, {
    message: 'body: ao menos um campo é obrigatório',
    path: ['body'],
  });

export const setTransactionReconciledRequest = z.strictObject({ reconciled: z.boolean() });

export const transactionEnvelope = z.strictObject({
  version: z.literal('v1'),
  data: transactionItem,
});

export const transactionWriteConflictEnvelope = z.strictObject({
  version: z.literal('v1'),
  error: z.enum(['account-negative-balance', 'transaction-conflict']),
});

export type CreateTransactionRequest = z.infer<typeof createTransactionRequest>;
export type UpdateTransactionRequest = z.infer<typeof updateTransactionRequest>;
export type SetTransactionReconciledRequest = z.infer<typeof setTransactionReconciledRequest>;
export type TransactionEnvelope = z.infer<typeof transactionEnvelope>;
export type TransactionWriteConflictEnvelope = z.infer<typeof transactionWriteConflictEnvelope>;

// ACCOUNTS FRONTEND (ADR-001 accounts frontend / SPEC §5.4): acréscimo ADITIVO
// ao v1. Dono, id, tenant e qualquer campo de saldo/principal caem no
// `strictObject` (400 nomeando o campo); `update` só aceita metadados.
export const accountTypeSchema = z.enum([
  'checking',
  'savings',
  'cash',
  'investment',
  'wallet',
  'physical_cash',
]);

export const accountConnectionStatusSchema = z.enum([
  'connected',
  'syncing',
  'error',
  'manual',
]);

export const accountItem = z.strictObject({
  id: z.uuid(),
  name: z.string().trim().min(1).max(120),
  type: accountTypeSchema,
  initialBalanceCents: z.number().int().nonnegative(),
  currentBalanceCents: z.number().int().nonnegative(),
  color: z.string().trim().max(32).nullable(),
  institution: z.string().trim().max(32).nullable(),
  agency: z.string().trim().max(16).nullable(),
  accountNumber: z.string().trim().max(32).nullable(),
  accountDigit: z.string().trim().max(2).nullable(),
  isDefault: z.boolean(),
  connectionStatus: accountConnectionStatusSchema,
});

export const accountEnvelope = z.strictObject({
  version: z.literal('v1'),
  data: accountItem,
});

export const accountListEnvelope = z.strictObject({
  version: z.literal('v1'),
  data: z.array(accountItem),
});

export const createAccountRequest = z.strictObject({
  name: z.string().trim().min(1).max(120),
  type: accountTypeSchema,
  initialBalanceCents: z.number().int().nonnegative(),
  color: z.string().trim().max(32).nullish(),
  institution: z.string().trim().max(32).nullish(),
  agency: z.string().trim().max(16).nullish(),
  accountNumber: z.string().trim().max(32).nullish(),
  accountDigit: z.string().trim().max(2).nullish(),
  isDefault: z.boolean().optional(),
  connectionStatus: accountConnectionStatusSchema.optional(),
});

export const updateAccountRequest = z
  .strictObject({
    name: z.string().trim().min(1).max(120).optional(),
    type: accountTypeSchema.optional(),
    color: z.string().trim().max(32).nullish().optional(),
    institution: z.string().trim().max(32).nullish().optional(),
    agency: z.string().trim().max(16).nullish().optional(),
    accountNumber: z.string().trim().max(32).nullish().optional(),
    accountDigit: z.string().trim().max(2).nullish().optional(),
  })
  .refine((body) => Object.keys(body).length > 0, {
    message: 'body: ao menos um campo é obrigatório',
    path: ['body'],
  });

export const accountWriteConflictEnvelope = z.strictObject({
  version: z.literal('v1'),
  error: z.enum(['account-has-history', 'account-conflict']),
});

export type AccountType = z.infer<typeof accountTypeSchema>;
export type AccountConnectionStatus = z.infer<typeof accountConnectionStatusSchema>;
export type AccountItem = z.infer<typeof accountItem>;
export type AccountEnvelope = z.infer<typeof accountEnvelope>;
export type AccountListEnvelope = z.infer<typeof accountListEnvelope>;
export type CreateAccountRequest = z.infer<typeof createAccountRequest>;
export type UpdateAccountRequest = z.infer<typeof updateAccountRequest>;
export type AccountWriteConflictEnvelope = z.infer<typeof accountWriteConflictEnvelope>;

// SESSÃO (fechamento): acréscimo ADITIVO ao v1. Dono lido de `Principal.sub`
// (AuthGuard); nenhum identificador de dono entra no payload — `sub`/`user_id`
// caem no `strictObject` (400 nomeando o campo). Sem PII além do próprio usuário.
// Logout revoga a FAMÍLIA do refresh apresentado (mesma `revokeFamily` usada no
// reuso em `refresh-service.ts`); revogar todas as famílias do `sub` foi
// descartado por expulsar outras sessões/dispositivos sem necessidade.
export const meResponse = z.strictObject({
  id: z.string().min(1),
  email: z.email(),
  role: z.string().min(1),
});

export const meEnvelope = z.strictObject({
  version: z.literal('v1'),
  data: meResponse,
});

export const logoutRequest = z.strictObject({
  refreshToken: z.string().min(1),
});

export const logoutResponse = z.strictObject({
  version: z.literal('v1'),
  data: z.strictObject({ revoked: z.literal(true) }),
});

export type MeResponse = z.infer<typeof meResponse>;
export type MeEnvelope = z.infer<typeof meEnvelope>;
export type LogoutRequest = z.infer<typeof logoutRequest>;
export type LogoutResponse = z.infer<typeof logoutResponse>;

// TRANSFERÊNCIA (ADR-001 transferência / SPEC §5.4): acréscimo ADITIVO ao v1.
// Dono, grupo, destino, `isTransfer`, categoria, tipo e `reconciled` NUNCA
// entram no request — caem no `strictObject` (400 nomeando o campo). O
// `split_group_id` é gerado no servidor e sai SÓ na resposta. Conflito reusa
// `transactionWriteConflictEnvelope`; nada novo é criado.
export const transferRequest = z.strictObject({
  sourceAccountId: z.uuid(),
  targetAccountId: z.uuid(),
  amountCents: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  description: z.string().trim().max(240).optional(),
  date: z.iso.date(),
});

export const transferEnvelope = z.strictObject({
  version: z.literal('v1'),
  data: z.strictObject({
    outId: z.uuid(),
    inId: z.uuid(),
    splitGroupId: z.uuid(),
  }),
});

export type TransferRequest = z.infer<typeof transferRequest>;
export type TransferEnvelope = z.infer<typeof transferEnvelope>;

// DASHBOARD KPIs (ADR-001 `dashboard-kpis-nest` §4/§5.2): acréscimo ADITIVO ao
// v1. Dono exclusivamente de `Principal.sub`; nenhum campo de identidade entra
// no payload. Todo `*_cents` é inteiro seguro (RN01); ausência de origem de
// faturas não gera chave nem zero fabricado (D-01). Datas UTC/civil do gravador
// (D-03), séries agregadas no backend (D-05).
const kpiCents = z
  .number()
  .int()
  .min(-Number.MAX_SAFE_INTEGER)
  .max(Number.MAX_SAFE_INTEGER);
const monthKey = z.string().regex(/^\d{4}-\d{2}$/);

export const mtdWindowSchema = z.strictObject({
  from: z.iso.date(),
  to: z.iso.date(),
  k2_realized_expense_cents: kpiCents,
  k3_realized_income_cents: kpiCents,
});

export const monthlySeriesPointSchema = z.strictObject({
  month: monthKey,
  incomeCents: kpiCents,
  expenseCents: kpiCents,
});

export const topCategorySchema = z.strictObject({
  categoryId: z.uuid().nullable(),
  totalCents: kpiCents,
});

export const dashboardKpisResponse = z.strictObject({
  month: z.iso.date(),
  as_of: z.iso.date(),
  k1_liquidity_cents: kpiCents,
  k2_realized_expense_cents: kpiCents,
  k3_realized_income_cents: kpiCents,
  k5_projected_balance_cents: kpiCents,
  mtd_current: mtdWindowSchema,
  mtd_previous: mtdWindowSchema,
  monthlySeries: z.array(monthlySeriesPointSchema).min(12).max(12),
  topCategories: z.array(topCategorySchema).max(5),
  hasAnyData: z.boolean(),
});

export const dashboardKpisEnvelope = z.strictObject({
  version: z.literal('v1'),
  data: dashboardKpisResponse,
});

// Aliases pedidos pela fatia: mesmas referências, nenhuma chave duplicada.
export const kpiResponse = dashboardKpisResponse;
export const kpiEnvelope = dashboardKpisEnvelope;
export const kpiSeriesSchema = monthlySeriesPointSchema;

export type MtdWindow = z.infer<typeof mtdWindowSchema>;
export type MonthlySeriesPoint = z.infer<typeof monthlySeriesPointSchema>;
export type TopCategory = z.infer<typeof topCategorySchema>;
export type DashboardKpisResponse = z.infer<typeof dashboardKpisResponse>;
export type DashboardKpisEnvelope = z.infer<typeof dashboardKpisEnvelope>;
export type KpiResponse = DashboardKpisResponse;
export type KpiEnvelope = DashboardKpisEnvelope;

// CARDS/INVOICES (ADR-001 cards-invoices-nest): acréscimo ADITIVO ao v1.
// Dono, tenant, total/pago/carimbo de quitação NUNCA entram no request —
// `strictObject` rejeita e nomeia o campo. `totalCents` só existe como valor da
// compra, nunca como total de fatura. Sem `auth.uid()`: a borda usa `Principal.sub`.
export const cardThemeSchema = z.enum([
  'midnight',
  'emerald',
  'violet',
  'platinum',
  'rose_gold',
]);
export const cardBrandSchema = z.enum([
  'visa',
  'mastercard',
  'amex',
  'elo',
  'hipercard',
  'other',
]);
export const invoiceStatusSchema = z.enum(['open', 'closed', 'paid']);

const cardCents = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const dayOfMonth = z.number().int().min(1).max(31);

export const creditCardItem = z.strictObject({
  id: z.uuid(),
  name: z.string().trim().min(1).max(120),
  accountId: z.uuid(),
  limitCents: cardCents,
  closingDay: dayOfMonth,
  dueDay: dayOfMonth,
  last4: z.string().nullable(),
  holderName: z.string().nullable(),
  expiryMmAa: z.string().nullable(),
  theme: cardThemeSchema,
  isDefault: z.boolean(),
});

export const creditCardEnvelope = z.strictObject({
  version: z.literal('v1'),
  data: creditCardItem,
});

export const creditCardListEnvelope = z.strictObject({
  version: z.literal('v1'),
  data: z.array(creditCardItem),
});

export const createCreditCardRequest = z.strictObject({
  accountId: z.uuid(),
  name: z.string().trim().min(1).max(120),
  limitCents: cardCents,
  closingDay: dayOfMonth,
  dueDay: dayOfMonth,
  last4: z.string().regex(/^\d{4}$/).optional(),
  holderName: z.string().trim().max(120).optional(),
  expiryMmAa: z.string().regex(/^(0[1-9]|1[0-2])\/\d{2}$/).optional(),
  theme: cardThemeSchema.optional(),
  // Bandeira é view-only (detecção pelo BIN na tela): aceita e descarta.
  brand: cardBrandSchema.optional(),
});

export const updateCreditCardRequest = z
  .strictObject({
    name: z.string().trim().min(1).max(120).optional(),
    accountId: z.uuid().optional(),
    limitCents: cardCents.optional(),
    closingDay: dayOfMonth.optional(),
    dueDay: dayOfMonth.optional(),
    last4: z.string().regex(/^\d{4}$/).nullish(),
    holderName: z.string().trim().max(120).nullish(),
    expiryMmAa: z.string().regex(/^(0[1-9]|1[0-2])\/\d{2}$/).nullish(),
    theme: cardThemeSchema.optional(),
    brand: cardBrandSchema.optional(),
  })
  .refine((body) => Object.keys(body).length > 0, {
    message: 'body: ao menos um campo é obrigatório',
    path: ['body'],
  });

export const setDefaultCardRequest = z.strictObject({ cardId: z.uuid() });

export const invoiceItem = z.strictObject({
  id: z.uuid(),
  creditCardId: z.uuid(),
  periodStart: z.iso.date(),
  periodEnd: z.iso.date(),
  dueDate: z.iso.date(),
  status: invoiceStatusSchema,
  totalCents: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  paidCents: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  paidAt: z.iso.datetime().nullable(),
});

export const invoiceEnvelope = z.strictObject({
  version: z.literal('v1'),
  data: invoiceItem,
});

export const invoiceListEnvelope = z.strictObject({
  version: z.literal('v1'),
  data: z.array(invoiceItem),
});

export const listInvoicesQuery = z.strictObject({
  cardId: z.uuid().optional(),
});

export const createInvoiceRequest = z.strictObject({
  creditCardId: z.uuid(),
  periodStart: z.iso.date(),
  periodEnd: z.iso.date(),
  dueDate: z.iso.date(),
});

export const payInvoiceRequest = z.strictObject({
  accountId: z.uuid(),
  date: z.iso.date(),
});

export const payInvoiceEnvelope = z.strictObject({
  version: z.literal('v1'),
  data: z.strictObject({
    invoiceId: z.uuid(),
    transferId: z.uuid(),
  }),
});

export const invoiceTotalEnvelope = z.strictObject({
  version: z.literal('v1'),
  data: z.strictObject({
    totalCents: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  }),
});

export const cardTransactionItem = z.strictObject({
  id: z.uuid(),
  accountId: z.uuid(),
  invoiceId: z.uuid().nullable(),
  categoryId: z.uuid().nullable(),
  installmentPlanId: z.uuid().nullable(),
  installmentNumber: z.number().int().positive().nullable(),
  amountCents: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  type: transactionTypeSchema,
  description: z.string(),
  date: z.iso.date(),
  isTransfer: z.boolean(),
});

export const cardTransactionEnvelope = z.strictObject({
  version: z.literal('v1'),
  data: cardTransactionItem,
});

export const cardPurchaseRequest = z.strictObject({
  cardId: z.uuid(),
  description: z.string().trim().min(1).max(240),
  totalCents: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  date: z.iso.date().optional(),
  categoryId: z.uuid().optional(),
  targetInvoiceId: z.uuid().optional(),
  competenceNote: z.string().trim().max(240).optional(),
});

export const installmentsRequest = z.strictObject({
  cardId: z.uuid(),
  description: z.string().trim().min(1).max(240),
  totalCents: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  count: z.number().int().min(2).max(24),
  firstDate: z.iso.date().optional(),
  categoryId: z.uuid().optional(),
  competenceNote: z.string().trim().max(240).optional(),
});

export const installmentsEnvelope = z.strictObject({
  version: z.literal('v1'),
  data: z.strictObject({
    planId: z.uuid(),
    rows: z.array(cardTransactionItem),
  }),
});

export const cardsErrorSchema = z.enum([
  'card-not-found',
  'card-has-history',
  'card-conflict',
  'invoice-not-found',
  'invoice-already-paid',
  'invoice-nothing-to-pay',
  'invoice-tenant-mismatch',
  'invoice-paid-locked',
  'invoice-card-mismatch',
  'purchase-invoice-paid',
  'invoice-conflict',
  'category-tenant-mismatch',
  'account-not-found',
  'plan-has-history',
  'plan-link-immutable',
  'invoice-link-immutable',
]);

export const cardsErrorEnvelope = z.strictObject({
  version: z.literal('v1'),
  error: cardsErrorSchema,
});

export type CardTheme = z.infer<typeof cardThemeSchema>;
export type CardBrand = z.infer<typeof cardBrandSchema>;
export type InvoiceStatus = z.infer<typeof invoiceStatusSchema>;
export type CreditCardItem = z.infer<typeof creditCardItem>;
export type CreditCardEnvelope = z.infer<typeof creditCardEnvelope>;
export type CreditCardListEnvelope = z.infer<typeof creditCardListEnvelope>;
export type CreateCreditCardRequest = z.infer<typeof createCreditCardRequest>;
export type UpdateCreditCardRequest = z.infer<typeof updateCreditCardRequest>;
export type SetDefaultCardRequest = z.infer<typeof setDefaultCardRequest>;
export type InvoiceItem = z.infer<typeof invoiceItem>;
export type InvoiceEnvelope = z.infer<typeof invoiceEnvelope>;
export type InvoiceListEnvelope = z.infer<typeof invoiceListEnvelope>;
export type ListInvoicesQuery = z.infer<typeof listInvoicesQuery>;
export type CreateInvoiceRequest = z.infer<typeof createInvoiceRequest>;
export type PayInvoiceRequest = z.infer<typeof payInvoiceRequest>;
export type PayInvoiceEnvelope = z.infer<typeof payInvoiceEnvelope>;
export type InvoiceTotalEnvelope = z.infer<typeof invoiceTotalEnvelope>;
export type CardTransactionItem = z.infer<typeof cardTransactionItem>;
export type CardTransactionEnvelope = z.infer<typeof cardTransactionEnvelope>;
export type CardPurchaseRequest = z.infer<typeof cardPurchaseRequest>;
export type InstallmentsRequest = z.infer<typeof installmentsRequest>;
export type InstallmentsEnvelope = z.infer<typeof installmentsEnvelope>;
export type CardsError = z.infer<typeof cardsErrorSchema>;
export type CardsErrorEnvelope = z.infer<typeof cardsErrorEnvelope>;

// OFX IMPORT (ofx-import-nest ADR-001 / COR-01..COR-05): acréscimo ADITIVO ao
// v1. Dono, tenant e `reconciled` NUNCA entram no payload — `strictObject`
// rejeita e nomeia o campo. Linha confirmada = exatamente sete chaves; data
// ISO civil (MM/DD rejeitado com `invalid-date`) e hash 64 hex do frontend.
export const ofxImportErrorSchema = z.enum([
  'invalid-date',
  'invalid-dedup',
  'account-not-found',
  'category-not-found',
  'import-limit-exceeded',
  'row-insert',
]);

export const ofxImportRow = z.strictObject({
  date: z.iso.date('invalid-date'),
  description: z.string().trim().min(1).max(240),
  amount_cents: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  type: transactionTypeSchema,
  category_id: z.uuid().nullish(),
  fitid: z.string().max(128).nullish(),
  dedup_hash: z.string().regex(/^[0-9a-f]{64}$/, 'invalid-dedup'),
});

export const ofxImportRequest = z.strictObject({
  accountId: z.uuid(),
  rows: z.array(ofxImportRow),
});

export const ofxImportReport = z.strictObject({
  inserted: z.number().int().nonnegative(),
  duplicates: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  aborted: z.number().int().nonnegative(),
  errors: z.array(z.string()),
});

export const ofxImportEnvelope = z.strictObject({
  version: z.literal('v1'),
  data: ofxImportReport,
});

export type OfxImportError = z.infer<typeof ofxImportErrorSchema>;
export type OfxImportRow = z.infer<typeof ofxImportRow>;
export type OfxImportRequest = z.infer<typeof ofxImportRequest>;
export type OfxImportReport = z.infer<typeof ofxImportReport>;
export type OfxImportEnvelope = z.infer<typeof ofxImportEnvelope>;

// BUDGETS (budgets-nest ADR-001 D-02/D-05): acréscimo ADITIVO ao v1. Um único
// envelope de leitura embute `spentCents`; dono e valor gasto nunca entram no
// request — `strictObject` rejeita e nomeia o campo. Nenhum schema acima é editado.
const BUDGET_MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])-01$/;

export const budgetMonth = z.string().regex(BUDGET_MONTH_RE, 'invalid-month');

const budgetCents = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const spentCentsSchema = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);

export const budgetItem = z.strictObject({
  id: z.uuid(),
  categoryId: z.uuid(),
  month: budgetMonth,
  limitCents: budgetCents,
});

export const budgetListItem = z.strictObject({
  ...budgetItem.shape,
  spentCents: spentCentsSchema,
});

export const budgetListEnvelope = z.strictObject({
  version: z.literal('v1'),
  data: z.array(budgetListItem),
});

export const budgetEnvelope = z.strictObject({
  version: z.literal('v1'),
  data: budgetItem,
});

export const listBudgetsQuery = z.strictObject({ month: budgetMonth });

export const createBudgetRequest = z.strictObject({
  categoryId: z.uuid(),
  month: budgetMonth,
  limitCents: budgetCents,
});

export const updateBudgetRequest = z
  .strictObject({
    month: budgetMonth.optional(),
    limitCents: budgetCents.optional(),
  })
  .refine((body) => Object.keys(body).length > 0, {
    message: 'body: ao menos um campo é obrigatório',
    path: ['body'],
  });

export const budgetConflictEnvelope = z.strictObject({
  version: z.literal('v1'),
  error: z.literal('budget-conflict'),
});

export type BudgetMonth = z.infer<typeof budgetMonth>;
export type BudgetItem = z.infer<typeof budgetItem>;
export type BudgetListItem = z.infer<typeof budgetListItem>;
export type BudgetListEnvelope = z.infer<typeof budgetListEnvelope>;
export type BudgetEnvelope = z.infer<typeof budgetEnvelope>;
export type ListBudgetsQuery = z.infer<typeof listBudgetsQuery>;
export type CreateBudgetRequest = z.infer<typeof createBudgetRequest>;
export type UpdateBudgetRequest = z.infer<typeof updateBudgetRequest>;
export type BudgetConflictEnvelope = z.infer<typeof budgetConflictEnvelope>;

// AUTH-FLOWS (ADR-001 auth-flows-nest): acréscimo ADITIVO ao v1. Dono nunca
// entra no request (`user_id`/`sub`/`tenant_id` caem no strictObject), nenhum
// envelope devolve token, e-mail de outro dono ou detalhe de banco. A unidade
// de senha é code point (D-09 / NIST SP 800-63B-4, consultado 2026-12-06).
export const authPasswordSchema = z.string().refine(
  (value) => [...value].length >= 15 && [...value].length <= 64,
  { message: 'password: deve ter entre 15 e 64 caracteres', path: ['password'] },
);

export const loginAuthRequest = z.strictObject({
  email: z.email(),
  password: authPasswordSchema,
});

export const signupRequest = z.strictObject({
  email: z.email(),
  password: authPasswordSchema,
  kind: z.enum(['pf', 'pj']),
  document: z.string().trim().regex(/^\d{11}$|^\d{14}$/, 'document: dígitos de CPF ou CNPJ'),
});

export const recoveryRequest = z.strictObject({ email: z.email() });

export const recoveryAcceptedEnvelope = z.strictObject({
  version: z.literal('v1'),
  data: z.strictObject({ accepted: z.literal(true) }),
});

export const recoveryIntrospectRequest = z.strictObject({ token: z.string().min(1) });

export const recoveryIntrospectEnvelope = z.strictObject({
  version: z.literal('v1'),
  data: z.strictObject({
    intentId: z.uuid(),
    origem: z.enum(['convite', 'recuperacao']),
    expiraEm: z.iso.datetime(),
  }),
});

export const passwordIntentEnvelope = z.strictObject({
  version: z.literal('v1'),
  data: z.strictObject({
    origem: z.enum(['convite', 'recuperacao']),
    estado: z.enum(['ativo', 'usado', 'revogado']),
    expiraEm: z.iso.datetime(),
  }),
});

export const passwordSetRequest = z.strictObject({
  intentId: z.uuid(),
  token: z.string().min(1),
  password: authPasswordSchema,
});

export const passwordChangeRequest = z.strictObject({
  currentPassword: z.string().min(1),
  password: authPasswordSchema,
});

export const authFlowAckEnvelope = z.strictObject({
  version: z.literal('v1'),
  data: z.strictObject({ updated: z.literal(true) }),
});

export const authFlowErrorEnvelope = z.strictObject({
  version: z.literal('v1'),
  error: z.string().min(1).max(64),
  field: z.string().min(1).max(64).optional(),
});

export type AuthPassword = z.infer<typeof authPasswordSchema>;
export type LoginAuthRequest = z.infer<typeof loginAuthRequest>;
export type SignupRequest = z.infer<typeof signupRequest>;
export type RecoveryRequest = z.infer<typeof recoveryRequest>;
export type RecoveryAcceptedEnvelope = z.infer<typeof recoveryAcceptedEnvelope>;
export type RecoveryIntrospectRequest = z.infer<typeof recoveryIntrospectRequest>;
export type RecoveryIntrospectEnvelope = z.infer<typeof recoveryIntrospectEnvelope>;
export type PasswordIntentEnvelope = z.infer<typeof passwordIntentEnvelope>;
export type PasswordSetRequest = z.infer<typeof passwordSetRequest>;
export type PasswordChangeRequest = z.infer<typeof passwordChangeRequest>;
export type AuthFlowAckEnvelope = z.infer<typeof authFlowAckEnvelope>;
export type AuthFlowErrorEnvelope = z.infer<typeof authFlowErrorEnvelope>;

// CONTROL-PLANE (ADR control-plane-auth-nest, D-06): acréscimo ADITIVO ao v1.
// Nenhum schema acima é editado. O dono NUNCA vem do request: `user_id`, `sub`,
// `tenant_id`, `role`, `mfa` e `aal` caem no `strictObject` (400 nomeando o
// campo). `mfa` é a autoridade do backend; `aal` é DERIVADO na emissão
// (`aal2` se mfa, senão `aal1`) e existe só para a chave de cache do gate.
export const controlPlaneCheckResponse = z.strictObject({
  authorized: z.literal(true),
  context: z.literal('control-plane'),
  role: z.string().min(1),
});

// Senha legada pode ser curta: a política 15..64 vale na criação/troca, não na
// verificação do login (o hasher decide).
export const operatorLoginRequest = z.strictObject({
  email: z.email(),
  password: z.string().min(1),
});

// Sessão do operador sem PII: id, papel e estado de MFA/aal derivado.
export const operatorSessionResponse = z.strictObject({
  id: z.string().min(1),
  role: z.string().min(1),
  mfa: z.boolean(),
  aal: z.enum(['aal1', 'aal2']),
});

export const operatorSessionEnvelope = z.strictObject({
  version: z.literal('v1'),
  data: operatorSessionResponse,
});

export const operatorMfaFactor = z.strictObject({
  id: z.uuid(),
  status: z.enum(['verified', 'unverified']),
  friendlyName: z.string().min(1).nullable(),
});

export const operatorMfaFactorsEnvelope = z.strictObject({
  version: z.literal('v1'),
  data: z.array(operatorMfaFactor),
});

// O segredo só aparece no enroll; challenge/verify/unenroll nunca o devolvem.
export const operatorMfaEnrollEnvelope = z.strictObject({
  version: z.literal('v1'),
  data: z.strictObject({
    factorId: z.uuid(),
    secret: z.string().min(1),
    uri: z.string().min(1),
  }),
});

export const operatorMfaChallengeRequest = z.strictObject({
  factorId: z.uuid(),
});

export const operatorMfaChallengeEnvelope = z.strictObject({
  version: z.literal('v1'),
  data: z.strictObject({ challengeId: z.uuid() }),
});

export const operatorMfaVerifyRequest = z.strictObject({
  factorId: z.uuid(),
  challengeId: z.uuid(),
  code: z.string().regex(/^\d{6}$/, 'code: 6 dígitos numéricos'),
});

export const operatorMfaVerifyEnvelope = z.strictObject({
  version: z.literal('v1'),
  data: z.strictObject({
    verified: z.literal(true),
    aal: z.literal('aal2'),
  }),
});

export const operatorMfaUnenrollRequest = z.strictObject({
  factorId: z.uuid(),
});

export type ControlPlaneCheckResponse = z.infer<typeof controlPlaneCheckResponse>;
export type OperatorLoginRequest = z.infer<typeof operatorLoginRequest>;
export type OperatorSessionResponse = z.infer<typeof operatorSessionResponse>;
export type OperatorSessionEnvelope = z.infer<typeof operatorSessionEnvelope>;
export type OperatorMfaFactor = z.infer<typeof operatorMfaFactor>;
export type OperatorMfaFactorsEnvelope = z.infer<typeof operatorMfaFactorsEnvelope>;
export type OperatorMfaEnrollEnvelope = z.infer<typeof operatorMfaEnrollEnvelope>;
export type OperatorMfaChallengeRequest = z.infer<typeof operatorMfaChallengeRequest>;
export type OperatorMfaChallengeEnvelope = z.infer<typeof operatorMfaChallengeEnvelope>;
export type OperatorMfaVerifyRequest = z.infer<typeof operatorMfaVerifyRequest>;
export type OperatorMfaVerifyEnvelope = z.infer<typeof operatorMfaVerifyEnvelope>;
export type OperatorMfaUnenrollRequest = z.infer<typeof operatorMfaUnenrollRequest>;

// CONTROL-PLANE ADMIN READS (ADR-001 reads-borda, RF-02): acréscimo ADITIVO.
// 13 pares request/response `strictObject` sob envelope `{version:'v1', data}`;
// o miolo preserva a forma vigente (array/objeto/escalar). O dono nunca vem do
// request: campo extra (incl. `user_id`, `sub`, `tenant_id` de dono, `role`,
// `mfa`, `aal`) é rejeitado nomeando o campo. `limit`/`offset` chegam como
// string na query e são coagidos a inteiro SEM faixa: o clamp 1..100 / >=0 é
// do servidor (use case), nunca rejeição. Billing sem chaves de provedor
// externo. Datas `YYYY-MM-DD` (dia 01 após truncamento mensal).
const adminReadDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const adminReadUuid = z.uuid();
const adminReadInt = z.coerce.number().int();

export const adminListTenantsQuery = z.strictObject({
  search: z.string().optional(),
  status: z.string().optional(),
  sort: z.string().optional(),
  dir: z.string().optional(),
  limit: adminReadInt.optional(),
  offset: adminReadInt.optional(),
});

export const adminCountTenantsQuery = z.strictObject({
  search: z.string().optional(),
  status: z.string().optional(),
});

export const adminListAuditQuery = z.strictObject({
  tenant: adminReadUuid.optional(),
  action: z.string().optional(),
  limit: adminReadInt.optional(),
  offset: adminReadInt.optional(),
});

export const adminListTenantSwitchesQuery = z.strictObject({
  tenant: adminReadUuid.optional(),
  limit: adminReadInt.optional(),
  offset: adminReadInt.optional(),
});

export const adminUsageSeriesQuery = z.strictObject({
  from: adminReadDate.optional(),
  to: adminReadDate.optional(),
  tenant: adminReadUuid.optional(),
});

export const adminMrrSummaryQuery = z.strictObject({
  competencia: adminReadDate.optional(),
});

export const adminListPendingInvitesQuery = z.strictObject({
  limit: adminReadInt.optional(),
  offset: adminReadInt.optional(),
});

export const adminTenantListRow = z.strictObject({
  id: adminReadUuid,
  kind: z.string(),
  cpf: z.string().nullable(),
  cnpj: z.string().nullable(),
  razao_social: z.string(),
  nome_fantasia: z.string().nullable(),
  plan_id: z.string(),
  subscription_status: z.string(),
  created_at: z.string(),
  owner_user_id: adminReadUuid,
});

export const adminTenantRow = z.strictObject({
  id: adminReadUuid,
  kind: z.string(),
  document: z.string().nullable(),
  razao_social: z.string(),
  nome_fantasia: z.string().nullable(),
  plan_id: z.string(),
  subscription_status: z.string(),
  created_at: z.string(),
});

export const adminMemberRow = z.strictObject({
  user_id: adminReadUuid,
  role: z.string(),
  created_at: z.string(),
});

export const adminAuditRow = z.strictObject({
  id: adminReadUuid,
  actor_id: adminReadUuid.nullable(),
  target_id: adminReadUuid.nullable(),
  tenant_id: adminReadUuid.nullable(),
  action: z.string(),
  from_value: z.string().nullable(),
  to_value: z.string().nullable(),
  reason: z.string().nullable(),
  at: z.string(),
});

export const adminTenantBillingSubscription = z.strictObject({
  plan_slug: z.string(),
  status: z.string(),
  trial_ends_at: z.string().nullable(),
  billing_day: z.number().int().nullable(),
  period_start: z.string().nullable(),
  period_end: z.string().nullable(),
  past_due_since: z.string().nullable(),
  pending_plan_slug: z.string().nullable(),
  pending_plan_at: z.string().nullable(),
  cancel_at_period_end: z.boolean().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});

export const adminTenantBillingInvoice = z.strictObject({
  id: adminReadUuid,
  competencia: z.string(),
  period_start: z.string().nullable(),
  period_end: z.string().nullable(),
  due_date: z.string().nullable(),
  amount_cents: z.number().int(),
  status: z.string(),
  paid_at: z.string().nullable(),
  created_at: z.string(),
});

export const adminTenantBilling = z.strictObject({
  subscription: adminTenantBillingSubscription.nullable(),
  invoices: z.strictObject({
    items: z.array(adminTenantBillingInvoice),
    total: z.number().int(),
  }),
  usage: z.null(),
});

export const adminTenantUsageRow = z.strictObject({
  resource: z.string(),
  used: z.number().int(),
  limit_max: z.number().int().nullable(),
});

export const adminTenantSwitchRow = z.strictObject({
  actor_id: adminReadUuid.nullable(),
  from_tenant_id: adminReadUuid.nullable(),
  to_tenant_id: adminReadUuid.nullable(),
  switched_at: z.string(),
  source: z.string(),
});

export const adminUsageSeriesRow = z.strictObject({
  competencia: z.string(),
  tenant_id: adminReadUuid,
  events: z.number().int(),
});

export const adminMrrSummary = z.strictObject({
  competencia: z.string(),
  mrr_cents: z.number().int(),
  active_count: z.number().int(),
  past_due_count: z.number().int(),
  overdue_cents: z.number().int(),
  overdue_count: z.number().int(),
});

export const adminPendingInviteRow = z.strictObject({
  invited_user_id: adminReadUuid,
  requested_at: z.string(),
  age_hours: z.number().int(),
  state: z.string(),
});

export const adminTenantOnboardingRow = z.strictObject({
  tenant_id: adminReadUuid,
  state: z.string(),
  missing: z.array(z.string()).nullable(),
});

const adminReadEnvelope = <T extends z.ZodTypeAny>(data: T) =>
  z.strictObject({ version: z.literal('v1'), data });

export const adminListTenantsEnvelope = adminReadEnvelope(z.array(adminTenantListRow));
export const adminCountTenantsEnvelope = adminReadEnvelope(z.number().int());
export const adminGetTenantEnvelope = adminReadEnvelope(z.array(adminTenantRow));
export const adminListMembersEnvelope = adminReadEnvelope(z.array(adminMemberRow));
export const adminListAuditEnvelope = adminReadEnvelope(z.array(adminAuditRow));
export const adminGetTenantBillingEnvelope = adminReadEnvelope(adminTenantBilling);
export const adminTenantUsageEnvelope = adminReadEnvelope(z.array(adminTenantUsageRow));
export const adminListTenantSwitchesEnvelope = adminReadEnvelope(z.array(adminTenantSwitchRow));
export const adminUsageSeriesEnvelope = adminReadEnvelope(z.array(adminUsageSeriesRow));
export const adminMrrSummaryEnvelope = adminReadEnvelope(adminMrrSummary);
export const adminListPendingInvitesEnvelope = adminReadEnvelope(z.array(adminPendingInviteRow));
export const adminTenantOnboardingStateEnvelope = adminReadEnvelope(z.array(adminTenantOnboardingRow));
export const adminInviteQuotaEnvelope = adminReadEnvelope(z.number().int());

export type AdminListTenantsQuery = z.infer<typeof adminListTenantsQuery>;
export type AdminCountTenantsQuery = z.infer<typeof adminCountTenantsQuery>;
export type AdminListAuditQuery = z.infer<typeof adminListAuditQuery>;
export type AdminListTenantSwitchesQuery = z.infer<typeof adminListTenantSwitchesQuery>;
export type AdminUsageSeriesQuery = z.infer<typeof adminUsageSeriesQuery>;
export type AdminMrrSummaryQuery = z.infer<typeof adminMrrSummaryQuery>;
export type AdminListPendingInvitesQuery = z.infer<typeof adminListPendingInvitesQuery>;
export type AdminTenantListRow = z.infer<typeof adminTenantListRow>;
export type AdminTenantRow = z.infer<typeof adminTenantRow>;
export type AdminMemberRow = z.infer<typeof adminMemberRow>;
export type AdminAuditRow = z.infer<typeof adminAuditRow>;
export type AdminTenantBillingSubscription = z.infer<typeof adminTenantBillingSubscription>;
export type AdminTenantBillingInvoice = z.infer<typeof adminTenantBillingInvoice>;
export type AdminTenantBilling = z.infer<typeof adminTenantBilling>;
export type AdminTenantUsageRow = z.infer<typeof adminTenantUsageRow>;
export type AdminTenantSwitchRow = z.infer<typeof adminTenantSwitchRow>;
export type AdminUsageSeriesRow = z.infer<typeof adminUsageSeriesRow>;
export type AdminMrrSummary = z.infer<typeof adminMrrSummary>;
export type AdminPendingInviteRow = z.infer<typeof adminPendingInviteRow>;
export type AdminTenantOnboardingRow = z.infer<typeof adminTenantOnboardingRow>;

// CONTROL-PLANE ADMIN WRITES (ADR-001 writes-borda, RF-04): acréscimo ADITIVO.
// 4 pares request/response `strictObject` sob envelope `{version:'v1', data}`;
// o miolo preserva a forma legada de cada escrita (objeto do override com
// `rejected` como outcome de negócio em sucesso, mínimo tipado do register
// cujo legado é `void`, booleano do cancel, string de estado do repair).
// Dono nunca vem do request: campo extra (incl. `user_id`, `sub`, `tenant_id`
// de dono, `role`, `p_actor`, `p_competencia`, `p_contract_version`) é
// rejeitado nomeando o campo. Tenant-alvo entra na rota; convidado entra
// como `targetUserId` no cancel — nenhum dos dois é o ator.
export const adminSubscriptionOverrideRequest = z.strictObject({
  plan: z.string().optional(),
  status: z.string().optional(),
  reason: z.string(),
});

export const adminSubscriptionOverrideResult = z.strictObject({
  outcome: z.string(),
  reason: z.string().nullable(),
  plan_slug: z.string().nullable(),
  status: z.string().nullable(),
  invoice_id: adminReadUuid.nullable(),
});

export const adminQuotaOverrideRequest = z.strictObject({
  resourceType: z.string(),
  reason: z.string(),
});

export const adminQuotaOverrideResult = z.strictObject({
  registered: z.literal(true),
});

export const adminInviteCancellationRequest = z.strictObject({
  targetUserId: adminReadUuid,
});

export const adminOnboardingRepairRequest = z.strictObject({});

const adminWriteEnvelope = <T extends z.ZodTypeAny>(data: T) =>
  z.strictObject({ version: z.literal('v1'), data });

export const adminSubscriptionOverrideEnvelope = adminWriteEnvelope(adminSubscriptionOverrideResult);
export const adminQuotaOverrideEnvelope = adminWriteEnvelope(adminQuotaOverrideResult);
export const adminInviteCancellationEnvelope = adminWriteEnvelope(z.boolean());
export const adminOnboardingRepairEnvelope = adminWriteEnvelope(z.string());

export type AdminSubscriptionOverrideRequest = z.infer<typeof adminSubscriptionOverrideRequest>;
export type AdminSubscriptionOverrideResult = z.infer<typeof adminSubscriptionOverrideResult>;
export type AdminQuotaOverrideRequest = z.infer<typeof adminQuotaOverrideRequest>;
export type AdminQuotaOverrideResult = z.infer<typeof adminQuotaOverrideResult>;
export type AdminInviteCancellationRequest = z.infer<typeof adminInviteCancellationRequest>;
export type AdminOnboardingRepairRequest = z.infer<typeof adminOnboardingRepairRequest>;

// CONTROL-PLANE EDGE-AUTH (ADR-001 edge-auth-borda, RF-04): acréscimo ADITIVO.
// 4 rotas sob auth/mfa/recovery-codes com envelope {version:'v1', data};
// verify absorvido no /auth/session (sem endpoint novo, schema intocado).
// Dono nunca vem do request: user_id/sub/owner/role/mfa/aal/p_actor/
// session_id/sessionId caem no strictObject (400 nomeando o campo).
// Plaintext só no 200 de generate/regenerate; status é whitelist sem hash.
const recoveryCodePattern = /^[a-z2-7]{24}$/;

export const operatorRecoveryCodeGenerateRequest = z.strictObject({});

export const operatorRecoveryCodeListResponse = z.strictObject({
  setId: z.uuid(),
  codes: z.array(z.string().regex(recoveryCodePattern)).length(10),
});

export const operatorRecoveryCodeStatusResponse = z.strictObject({
  total: z.literal(10),
  remaining: z.number().int().min(0).max(10),
  low: z.boolean(),
  codes: z
    .array(z.strictObject({ id: z.uuid(), usedAt: z.string().nullable() }))
    .length(10),
});

// Ausente ou divergente vira 409 nomeado no use case (0 escrita), como no
// legado; tipo errado cai no strictObject (400 nomeando o campo).
export const operatorRecoveryCodesRegenerateRequest = z.strictObject({
  confirmation: z.string().optional(),
});

export const operatorRecoveryCodeConsumeRequest = z.strictObject({
  code: z.string().min(1),
});

export const operatorRecoveryCodeConsumeOutcome = z.discriminatedUnion('ok', [
  z.strictObject({
    ok: z.literal(true),
    remaining: z.number().int().min(0).max(10),
  }),
  z.strictObject({
    ok: z.literal(false),
    error: z.enum([
      'mfa-recovery-code-invalid',
      'mfa-recovery-code-used',
      'mfa-recovery-locked',
      'mfa-recovery-no-active-set',
    ]),
    attemptsRemaining: z.number().int().min(0).max(5).optional(),
    retryAfterSeconds: z.number().int().positive().optional(),
  }),
]);

const recoveryCodesEnvelope = <T extends z.ZodTypeAny>(data: T) =>
  z.strictObject({ version: z.literal('v1'), data });

export const operatorRecoveryCodeListEnvelope = recoveryCodesEnvelope(operatorRecoveryCodeListResponse);
export const operatorRecoveryCodeStatusEnvelope = recoveryCodesEnvelope(operatorRecoveryCodeStatusResponse);
export const operatorRecoveryCodesRegenerateEnvelope = recoveryCodesEnvelope(operatorRecoveryCodeListResponse);
export const operatorRecoveryCodeConsumeEnvelope = recoveryCodesEnvelope(operatorRecoveryCodeConsumeOutcome);

export type OperatorRecoveryCodeGenerateRequest = z.infer<typeof operatorRecoveryCodeGenerateRequest>;
export type OperatorRecoveryCodeListResponse = z.infer<typeof operatorRecoveryCodeListResponse>;
export type OperatorRecoveryCodeStatusResponse = z.infer<typeof operatorRecoveryCodeStatusResponse>;
export type OperatorRecoveryCodesRegenerateRequest = z.infer<typeof operatorRecoveryCodesRegenerateRequest>;
export type OperatorRecoveryCodeConsumeRequest = z.infer<typeof operatorRecoveryCodeConsumeRequest>;
export type OperatorRecoveryCodeConsumeOutcome = z.infer<typeof operatorRecoveryCodeConsumeOutcome>;

// CONTROL-PLANE ADMIN INVITES (ADR-001 invite-borda, RF-06): acréscimo ADITIVO.
// POST /admin/writes/invites leva só `email` (nunca dono); resposta preserva
// a forma legada observável `{userId, state}`. DELETE
// /admin/writes/invites/:userId não leva corpo; resposta `{ok:true}`.
// Mapa Q-04 (SPEC §4/§5.3): 429 único `invite-rate-limited` para throttle e
// cota; vinculado no DELETE é 409 nomeado no módulo (não faz parte do schema).
export const adminInviteRequest = z.strictObject({
  email: z.string().max(254).regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/),
});

export const adminInviteResult = z.strictObject({
  userId: adminReadUuid,
  state: z.enum(['invited', 'existing']),
});

export const adminInviteDeletionResult = z.strictObject({
  ok: z.literal(true),
});

const adminInviteEnvelopeOf = <T extends z.ZodTypeAny>(data: T) =>
  z.strictObject({ version: z.literal('v1'), data });

export const adminInviteEnvelope = adminInviteEnvelopeOf(adminInviteResult);
export const adminInviteDeletionEnvelope = adminInviteEnvelopeOf(adminInviteDeletionResult);

export type AdminInviteRequest = z.infer<typeof adminInviteRequest>;
export type AdminInviteResult = z.infer<typeof adminInviteResult>;
export type AdminInviteDeletionResult = z.infer<typeof adminInviteDeletionResult>;

// RULES (ADR-001 fatia 6 / D-05): acréscimo ADITIVO ao v1. A resposta é a
// projeção de leitura de `cliente.rules`; o dono NUNCA vem do payload
// (`userId`/`user_id`/`sub`/`owner`/`role`/`tenant_id` caem no `strictObject`
// com 400 nomeando o campo). Nenhum schema acima é editado.
export const ruleItem = z.strictObject({
  keyword: z.string().trim().min(1).max(120),
  targetCategoryId: z.uuid(),
  priority: z.number().int(),
});

export const ruleListEnvelope = z.strictObject({
  version: z.literal('v1'),
  data: z.array(ruleItem),
});

export type RuleItem = z.infer<typeof ruleItem>;
export type RuleListEnvelope = z.infer<typeof ruleListEnvelope>;
