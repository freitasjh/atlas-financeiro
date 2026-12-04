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

/**
 * Fonte lógica de uso (`cliente.transactions`) usada apenas para contar
 * categorias em uso. NÃO é criada por esta fatia em produção: o golden/delete a
 * semeia por DDL de teste (R3; ADR-001 §6). A tabela real `transactions`
 * permanece no Supabase (D4).
 */
export const transactionsUsage = clienteSchema.table('transactions', {
  id: uuid('id').primaryKey(),
  userId: uuid('user_id').notNull(),
  categoryId: uuid('category_id'),
});
