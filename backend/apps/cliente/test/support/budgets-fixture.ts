import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Pool } from 'pg';
import { applyGuardedSql, stripOuterTransaction } from './migrate';

/** budgets-nest D-03 — helper PRÓPRIO: `applyClienteMigration` permanece ponto-no-tempo (até 007). */
export const BUDGETS_MIGRATION_NAME = '010_cliente_budgets.sql';
const BUDGETS_MIGRATION = path.resolve(process.cwd(), 'migrations/010_cliente_budgets.sql');

/** Aplica a `010` pelo mesmo guard de versão, sem alterar as migrations legadas. */
export async function applyBudgetsMigration(pool: Pool): Promise<void> {
  const sql = stripOuterTransaction(readFileSync(BUDGETS_MIGRATION, 'utf8'));
  await applyGuardedSql(pool, BUDGETS_MIGRATION_NAME, sql);
}

/** Limpeza por dono efêmero: tetos, linhas de gasto e categorias, nessa ordem. */
export async function cleanBudgets(pool: Pool, users: readonly string[]): Promise<void> {
  if (users.length === 0) return;
  await pool.query('DELETE FROM cliente.budgets WHERE user_id = ANY($1::uuid[])', [users]);
  await pool.query('DELETE FROM cliente.transactions WHERE user_id = ANY($1::uuid[])', [users]);
  await pool.query('DELETE FROM cliente.categories WHERE user_id = ANY($1::uuid[])', [users]);
}

/** Categorias de `cliente` — ÚNICA origem válida de `category_id` de teto (D-04). */
export async function seedBudgetCategories(
  pool: Pool,
  userId: string,
  ids: readonly string[],
): Promise<void> {
  for (let index = 0; index < ids.length; index += 1) {
    await pool.query(
      `INSERT INTO cliente.categories (id, user_id, name, type)
       VALUES ($1, $2, $3, 'expense')
       ON CONFLICT (id) DO UPDATE SET user_id = EXCLUDED.user_id, name = EXCLUDED.name`,
      [ids[index], userId, `budget-cat-${index}`],
    );
  }
}

export interface BudgetTransactionSeed {
  readonly categoryId: string | null;
  readonly amountCents: number;
  readonly type: 'expense' | 'income';
  readonly date: string;
  readonly isTransfer?: boolean;
}

/** Linhas de gasto com dono: colunas de `004`, sem depender de `009`. */
export async function seedBudgetTransactions(
  pool: Pool,
  userId: string,
  rows: readonly BudgetTransactionSeed[],
): Promise<void> {
  for (const row of rows) {
    await pool.query(
      `INSERT INTO cliente.transactions
         (user_id, account_id, category_id, amount_cents, type, date, is_transfer)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        userId,
        '99999999-9999-4999-8999-999999999999',
        row.categoryId,
        row.amountCents,
        row.type,
        row.date,
        row.isTransfer ?? false,
      ],
    );
  }
}
