import {
  bigint,
  boolean,
  date,
  index,
  integer,
  pgSchema,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

/**
 * Declaração Drizzle CANÔNICA de `cliente.transactions` (SPEC §5.2): as 12
 * colunas do recorte de leitura + `split_group_id` (007, nullable, só a
 * transferência preenche). Nenhuma DDL é gerada aqui; as tabelas vêm das
 * migrations versionadas `004` (+`007`), que também contêm a ordem dos índices.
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
    // `008` — colunas aditivas de vínculo; nenhuma DDL é gerada aqui.
    invoiceId: uuid('invoice_id'),
    installmentNumber: integer('installment_number'),
    amountCents: bigint('amount_cents', { mode: 'number' }).notNull(),
    type: text('type').notNull(),
    description: text('description').notNull().default(''),
    date: date('date').notNull(),
    isTransfer: boolean('is_transfer').notNull().default(false),
    reconciled: boolean('reconciled').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    // 007 — vínculo das 2 pernas da transferência; NULL nas linhas de CRUD comum.
    splitGroupId: uuid('split_group_id'),
  },
  (table) => [
    // `.desc()` espelha a ordem do DDL `004` (user_id, date DESC, created_at DESC).
    index('ix_transactions_user_list').on(
      table.userId,
      table.date.desc(),
      table.createdAt.desc(),
    ),
    index('ix_transactions_user_category').on(table.userId, table.categoryId),
    // Espelha o índice parcial da `007`; parcial serve ao grupo do dono sem
    // indexar as linhas comuns.
    index('ix_transactions_user_split_group')
      .on(table.userId, table.splitGroupId)
      .where(sql`split_group_id IS NOT NULL`),
  ],
);
