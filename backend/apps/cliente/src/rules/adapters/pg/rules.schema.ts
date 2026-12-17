import { index, integer, pgSchema, text, timestamp, uuid } from 'drizzle-orm/pg-core';

/**
 * Recorte Drizzle de `cliente.rules` (SPEC §5.2): colunas exatamente as
 * congeladas no ADR. Nenhuma DDL é gerada aqui; a tabela vem da migration
 * versionada `017_cliente_rules.sql`.
 */
export const clienteSchema = pgSchema('cliente');

export const rules = clienteSchema.table(
  'rules',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull(),
    keyword: text('keyword').notNull(),
    targetCategoryId: uuid('target_category_id').notNull(),
    priority: integer('priority').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('ix_rules_user_priority_keyword').on(table.userId, table.priority, table.keyword),
  ],
);
