import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import type { Pool } from 'pg';
import { AppModule } from '../../src/app.module';
import { SESSION_STORE, createInMemorySessionStore } from '../../src/auth/session-store';
import { CLIENTE_DB } from '../../src/database/database.tokens';
import { namedDbFor } from './c2-role';
import { createTestApp, type TestEnv } from './setup';
import type { TransactionSeedRow } from './transactions-fixture';

/**
 * Fixture da borda de ESCRITA de `transactions` (RF-01..RF-09). Semeia pela
 * conexão de teste/owner, nunca pela API; `initial_balance_cents` é a base do
 * recalc e `current_balance_cents` é o cache que o service reescreve.
 */
export interface AccountSeedRow {
  readonly id?: string;
  readonly userId: string;
  readonly initialBalanceCents?: number;
  readonly currentBalanceCents?: number;
  readonly isDefault?: boolean;
}

export interface CategorySeedRow {
  readonly id?: string;
  readonly userId: string;
  readonly name?: string;
  readonly type?: 'income' | 'expense';
}

export interface WriteSeed {
  readonly accounts?: readonly AccountSeedRow[];
  readonly categories?: readonly CategorySeedRow[];
  readonly transactions?: readonly TransactionSeedRow[];
}

export interface BalanceSnapshot {
  readonly initialCents: number;
  readonly currentCents: number;
}

// Sufixo por processo: duas execuções da suíte no mesmo banco não sobrescrevem
// o trigger de falha uma da outra.
const FAULT_SUFFIX = `_${process.pid}`;
const FAULT_FUNCTION = `cliente.__test_accounts_update_fault${FAULT_SUFFIX}`;
const FAULT_TRIGGER = `__test_accounts_update_fault${FAULT_SUFFIX}`;
const CONFLICT_FUNCTION = `cliente.__test_accounts_conflict_fault${FAULT_SUFFIX}`;
const CONFLICT_TRIGGER = `__test_accounts_conflict_fault${FAULT_SUFFIX}`;

/** App Nest real da borda de escrita, com a conexão de teste injetada. */
export async function startWriteApp(env: TestEnv, pool: Pool): Promise<INestApplication> {
  return createTestApp(AppModule, CLIENTE_DB, namedDbFor(pool), [
    { token: SESSION_STORE, value: createInMemorySessionStore() },
  ]);
}

export function accountRow(
  overrides: Partial<AccountSeedRow> & Pick<AccountSeedRow, 'userId'>,
): AccountSeedRow {
  return { id: randomUUID(), ...overrides };
}

export function categoryRow(
  overrides: Partial<CategorySeedRow> & Pick<CategorySeedRow, 'userId'>,
): CategorySeedRow {
  return { id: randomUUID(), ...overrides };
}

/** Semeia contas/categorias/transações ANTES do caso; o chamador limpa por dono. */
export async function seedWriteFixtures(pool: Pool, seed: WriteSeed): Promise<void> {
  for (const account of seed.accounts ?? []) {
    await pool.query(
      `INSERT INTO cliente.accounts
         (id, user_id, is_default, initial_balance_cents, current_balance_cents)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        account.id ?? randomUUID(),
        account.userId,
        account.isDefault ?? false,
        account.initialBalanceCents ?? 0,
        account.currentBalanceCents ?? account.initialBalanceCents ?? 0,
      ],
    );
  }
  for (const category of seed.categories ?? []) {
    await pool.query(
      `INSERT INTO cliente.categories (id, user_id, name, type)
       VALUES ($1, $2, $3, $4)`,
      [
        category.id ?? randomUUID(),
        category.userId,
        category.name ?? 'categoria',
        category.type ?? 'expense',
      ],
    );
  }
  for (const row of seed.transactions ?? []) {
    if (row.installmentPlanId) {
      const table = await pool.query<{ reg: string | null }>(
        "SELECT to_regclass('cliente.installment_plans') AS reg",
      );
      if (table.rows[0]?.reg) {
        await pool.query(
          `INSERT INTO cliente.installment_plans
             (id, user_id, description, total_amount_cents, total_installments)
           VALUES ($1, $2, 'fixture', 0, 2) ON CONFLICT (id) DO NOTHING`,
          [row.installmentPlanId, row.userId],
        );
      }
    }
    await pool.query(
      `INSERT INTO cliente.transactions
         (id, user_id, account_id, category_id, installment_plan_id, amount_cents,
          type, description, date, is_transfer, reconciled, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [
        row.id,
        row.userId,
        row.accountId,
        row.categoryId ?? null,
        row.installmentPlanId ?? null,
        row.amountCents ?? 0,
        row.type ?? 'expense',
        row.description ?? '',
        row.date,
        row.isTransfer ?? false,
        row.reconciled ?? false,
        row.createdAt ?? `${row.date}T12:00:00Z`,
      ],
    );
  }
}

/** Limpeza por dono, na ordem das dependências lógicas (sem FK entre elas). */
export async function deleteWriteFixtures(pool: Pool, userIds: readonly string[]): Promise<void> {
  await pool.query('DELETE FROM cliente.transactions WHERE user_id = ANY($1::uuid[])', [userIds]);
  await pool.query('DELETE FROM cliente.categories WHERE user_id = ANY($1::uuid[])', [userIds]);
  await pool.query('DELETE FROM cliente.accounts WHERE user_id = ANY($1::uuid[])', [userIds]);
}

export async function balanceOf(pool: Pool, accountId: string): Promise<BalanceSnapshot> {
  const result = await pool.query<{ initial_cents: string; current_cents: string }>(
    `SELECT initial_balance_cents::text AS initial_cents,
            current_balance_cents::text AS current_cents
       FROM cliente.accounts WHERE id = $1`,
    [accountId],
  );
  const row = result.rows[0];
  if (!row) throw new Error(`conta ${accountId} ausente`);
  return { initialCents: Number(row.initial_cents), currentCents: Number(row.current_cents) };
}

export async function countOwnTransactions(pool: Pool, userId: string): Promise<number> {
  const result = await pool.query<{ n: number }>(
    'SELECT count(*)::int AS n FROM cliente.transactions WHERE user_id = $1',
    [userId],
  );
  return result.rows[0]?.n ?? 0;
}

/**
 * Falha INJETADA (RF-06): trigger que aborta o `UPDATE` de uma conta sentinela
 * específica. Escopo por `NEW.id` evita interferir em specs paralelos; nenhum
 * código de produção é tocado.
 */
export async function installAccountsUpdateFault(
  pool: Pool,
  accountId: string,
  sqlState: 'P0001' | '40P01' = 'P0001',
): Promise<void> {
  const sentinel = accountId.replace(/'/g, "''");
  const conflict = sqlState === '40P01';
  const fn = conflict ? CONFLICT_FUNCTION : FAULT_FUNCTION;
  const trigger = conflict ? CONFLICT_TRIGGER : FAULT_TRIGGER;
  await pool.query(`
    CREATE OR REPLACE FUNCTION ${fn}() RETURNS trigger
    LANGUAGE plpgsql AS $fn$
    BEGIN
      IF NEW.id = '${sentinel}'::uuid THEN
        RAISE EXCEPTION 'injected accounts update failure' USING ERRCODE = '${sqlState}';
      END IF;
      RETURN NEW;
    END
    $fn$;
    DROP TRIGGER IF EXISTS ${trigger} ON cliente.accounts;
    CREATE TRIGGER ${trigger}
      BEFORE UPDATE ON cliente.accounts
      FOR EACH ROW EXECUTE FUNCTION ${fn}();
  `);
}

export async function removeAccountsUpdateFault(pool: Pool): Promise<void> {
  await pool.query(`
    DROP TRIGGER IF EXISTS ${FAULT_TRIGGER} ON cliente.accounts;
    DROP TRIGGER IF EXISTS ${CONFLICT_TRIGGER} ON cliente.accounts;
    DROP FUNCTION IF EXISTS ${FAULT_FUNCTION}();
    DROP FUNCTION IF EXISTS ${CONFLICT_FUNCTION}();
  `);
}
