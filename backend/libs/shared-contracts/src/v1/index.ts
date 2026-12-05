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
