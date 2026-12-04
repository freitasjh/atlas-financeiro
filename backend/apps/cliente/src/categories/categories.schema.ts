import { index, pgSchema, text, timestamp, uuid } from 'drizzle-orm/pg-core';

/**
 * Recorte Drizzle de `cliente.categories` (SPEC §5.2): colunas exatamente as
 * congeladas no ADR — sem `parent_id`, `is_system`, `icon_code`,
 * `spending_limit_cents` ou `updated_at`. Nenhuma DDL é gerada aqui; a tabela
 * vem da migration versionada `002_cliente_categories.sql`.
 */
export const clienteSchema = pgSchema('cliente');

export const categories = clienteSchema.table(
  'categories',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull(),
    name: text('name').notNull(),
    type: text('type').notNull(),
    colorHex: text('color_hex'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('ix_categories_user_id').on(table.userId)],
);

