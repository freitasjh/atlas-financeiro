import { sql } from 'drizzle-orm';
import { bigint, boolean, pgSchema, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

/**
 * Recorte da tabela `accounts` referenciado pela promoção decidida (RF-02):
 * `id`, `user_id`, `is_default` (SPEC §5.1; 0045/0046; 003). A `005` (ADR-001
 * escrita) acrescenta `initial_balance_cents` (base do recalc) e
 * `current_balance_cents` (cache derivado). A `006` (accounts frontend)
 * acrescenta as 8 colunas de metadados. O índice parcial único espelha
 * `ux_accounts_user_default` (003:13-14): no máximo uma principal por usuário.
 * Nenhuma DDL é gerada aqui — a criação em produção pertence às migrations.
 */
export const clienteSchema = pgSchema('cliente');

export const accounts = clienteSchema.table(
  'accounts',
  {
    id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
    userId: uuid('user_id').notNull(),
    isDefault: boolean('is_default').notNull().default(false),
    initialBalanceCents: bigint('initial_balance_cents', { mode: 'number' })
      .notNull()
      .default(0),
    currentBalanceCents: bigint('current_balance_cents', { mode: 'number' })
      .notNull()
      .default(0),
    name: text('name').notNull().default(''),
    type: text('type').notNull().default('checking'),
    color: text('color'),
    institution: text('institution'),
    agency: text('agency'),
    accountNumber: text('account_number'),
    accountDigit: text('account_digit'),
    connectionStatus: text('connection_status').notNull().default('manual'),
  },
  (table) => [
    uniqueIndex('ux_accounts_user_default')
      .on(table.userId)
      .where(sql`${table.isDefault}`),
  ],
);
