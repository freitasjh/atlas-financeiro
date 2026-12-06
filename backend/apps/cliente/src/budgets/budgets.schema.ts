import { bigint, date, index, pgSchema, timestamp, uuid } from 'drizzle-orm/pg-core';

/**
 * Declaração Drizzle de `cliente.budgets` (SPEC §5.2 / D-03): colunas congeladas
 * pela migration `010`. Nenhuma DDL é gerada aqui; sem coluna de inquilino ou quota.
 */
export const clienteSchema = pgSchema('cliente');

export const budgets = clienteSchema.table(
  'budgets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull(),
    categoryId: uuid('category_id').notNull(),
    month: date('month').notNull(),
    limitCents: bigint('limit_cents', { mode: 'number' }).notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('ix_budgets_user_month').on(table.userId, table.month)],
);
