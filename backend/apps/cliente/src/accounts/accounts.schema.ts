import { sql } from 'drizzle-orm';
import { boolean, pgSchema, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

/**
 * Recorte da tabela `accounts` referenciado pela promoção decidida (RF-02):
 * `id`, `user_id`, `is_default` (SPEC §5.1; 0045/0046). O índice parcial único
 * espelha `ux_accounts_user_default` (0045:18-20): no máximo uma principal por
 * usuário. Nenhuma DDL é gerada aqui — a criação em produção pertence ao dono
 * de Q4, fora desta fatia.
 */
export const clienteSchema = pgSchema('cliente');

export const accounts = clienteSchema.table(
  'accounts',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id').notNull(),
    isDefault: boolean('is_default').notNull().default(false),
  },
  (table) => [
    uniqueIndex('ux_accounts_user_default')
      .on(table.userId)
      .where(sql`${table.isDefault}`),
  ],
);
