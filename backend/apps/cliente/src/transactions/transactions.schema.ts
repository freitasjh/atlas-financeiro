import { bigint, boolean, date, index, pgSchema, text, timestamp, uuid } from 'drizzle-orm/pg-core';

/**
 * Declaração Drizzle CANÔNICA de `cliente.transactions` (SPEC §5.2): exatamente
 * as 12 colunas do recorte de leitura. Nenhuma DDL é gerada aqui; a tabela vem
 * da migration versionada `004_cliente_transactions.sql`, que também contém a
 * ordem `DESC` dos índices.
 */
export const clienteSchema = pgSchema('cliente');

export const transactions = clienteSchema.table(
  'transactions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull(),
    accountId: uuid('account_id').notNull(),
    categoryId: uuid('category_id'),
    installmentPlanId: uuid('installment_plan_id'),
    amountCents: bigint('amount_cents', { mode: 'number' }).notNull(),
    type: text('type').notNull(),
    description: text('description').notNull().default(''),
    date: date('date').notNull(),
    isTransfer: boolean('is_transfer').notNull().default(false),
    reconciled: boolean('reconciled').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // `.desc()` espelha a ordem do DDL `004` (user_id, date DESC, created_at DESC).
    index('ix_transactions_user_list').on(
      table.userId,
      table.date.desc(),
      table.createdAt.desc(),
    ),
    index('ix_transactions_user_category').on(table.userId, table.categoryId),
  ],
);
