import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { loadB2Env } from './support/b2-gate';
import { cleanBudgets, applyBudgetsMigration } from './support/budgets-fixture';
import { applyClienteMigration } from './support/migrate';

const ROOT = path.resolve(process.cwd(), '..');
const MIGRATION = path.resolve(process.cwd(), 'migrations/010_cliente_budgets.sql');
const FROZEN = [
  'supabase/migrations/0002_core.sql',
  'supabase/migrations/0003_ingestao.sql',
  'backend/migrations/004_cliente_transactions.sql',
  'backend/migrations/005_cliente_transactions_escrita.sql',
  'backend/migrations/006_cliente_accounts_frontend.sql',
  'backend/migrations/007_cliente_transferencia.sql',
  'backend/migrations/008_cliente_cards.sql',
  'backend/migrations/009_cliente_ofx.sql',
];

/**
 * RF-01 / D-03 / D-04 — DDL aditiva em `cliente`, sem backfill, sem edição de
 * migration aplicada. Guard próprio: `applyClienteMigration` continua até 007.
 */
describe('RF-01 — migration 010_cliente_budgets.sql (DDL aditiva, constraints nomeadas)', () => {
  let pool: Pool;

  beforeAll(async () => {
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
    pool = new Pool({ connectionString: b2.CLIENTE_DATABASE_URL });
    await applyClienteMigration(pool);
    await applyBudgetsMigration(pool);
    await applyBudgetsMigration(pool);
  });

  afterAll(async () => {
    await pool?.end();
  });

  it('whenMigrationApplied_thenClienteBudgetsHasFrozenColumnsBigintAndIndex', async () => {
    const table = await pool.query<{ reg: string | null; schema: string | null }>(
      `SELECT to_regclass('cliente.budgets')::text AS reg,
              (SELECT n.nspname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE c.oid = 'cliente.budgets'::regclass) AS schema`,
    );
    expect(table.rows[0].reg).toMatch(/^(?:cliente\.)?budgets$/);
    expect(table.rows[0].schema).toBe('cliente');

    const columns = await pool.query<{ column_name: string; data_type: string }>(
      `SELECT column_name, data_type FROM information_schema.columns
        WHERE table_schema = 'cliente' AND table_name = 'budgets' ORDER BY column_name`,
    );
    expect(columns.rows.map((row) => [row.column_name, row.data_type])).toEqual([
      ['category_id', 'uuid'],
      ['created_at', 'timestamp with time zone'],
      ['id', 'uuid'],
      ['limit_cents', 'bigint'],
      ['month', 'date'],
      ['user_id', 'uuid'],
    ]);

    const indexes = await pool.query<{ indexname: string }>(
      "SELECT indexname FROM pg_indexes WHERE schemaname = 'cliente' AND tablename = 'budgets'",
    );
    expect(indexes.rows.map((row) => row.indexname)).toContain('ix_budgets_user_month');
  });

  it('whenConstraintsInspected_thenUniqueCheckAndIntraSchemaCascadeAreNamed', async () => {
    const result = await pool.query<{ conname: string; contype: string; def: string }>(
      `SELECT conname, contype, pg_get_constraintdef(oid) AS def
         FROM pg_constraint WHERE conrelid = 'cliente.budgets'::regclass`,
    );
    const byName = new Map(result.rows.map((row) => [row.conname, row]));
    const unique = byName.get('budgets_user_category_month_key');
    expect(unique?.contype).toBe('u');
    for (const column of ['user_id', 'category_id', 'month']) {
      expect(unique?.def).toContain(column);
    }
    const check = byName.get('budgets_month_first_day');
    expect(check?.contype).toBe('c');
    expect(check?.def).toContain('1');

    const foreignKeys = result.rows.filter((row) => row.contype === 'f');
    expect(foreignKeys).toHaveLength(1);
    expect(foreignKeys[0].def).toContain('categories(id)');
    expect(foreignKeys[0].def).toContain('ON DELETE CASCADE');
    expect(foreignKeys[0].def).not.toContain('public.categories');
  });

  it('whenRlsInspected_thenEnableAndForceWithGucPolicy', async () => {
    const table = await pool.query<{ relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `SELECT relrowsecurity, relforcerowsecurity FROM pg_class
        WHERE oid = 'cliente.budgets'::regclass`,
    );
    expect(table.rows[0]).toMatchObject({ relrowsecurity: true, relforcerowsecurity: true });

    const policies = await pool.query<{ policyname: string }>(
      "SELECT policyname FROM pg_policies WHERE schemaname = 'cliente' AND tablename = 'budgets'",
    );
    expect(policies.rows.map((row) => row.policyname)).toContain('budgets_own');
  });

  it('whenAppliedTwice_thenGuardSkipsAndNoBackfillOrLegacyEdit', () => {
    const sql = readFileSync(MIGRATION, 'utf8');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS cliente.budgets');
    expect(sql).not.toContain('auth.uid()');
    expect(sql).not.toContain('public.categories');
    expect(sql).not.toMatch(/INSERT\s+INTO/i);
    expect(sql).not.toMatch(/DROP\s+(COLUMN|TABLE|SCHEMA)/i);
    expect(sql).not.toMatch(/TRUNCATE/i);

    const diff = execFileSync('git', ['diff', '--', ...FROZEN], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    expect(diff, 'migrations legadas byte-a-byte').toBe('');
  });

  it('whenCascadeRuns_thenDeletingCategoryRemovesItsBudget', async () => {
    const owner = '00000000-0000-4000-8000-0000000000b1';
    const category = '00000000-0000-4000-8000-0000000000b2';
    await cleanBudgets(pool, [owner]);
    await pool.query(
      `INSERT INTO cliente.categories (id, user_id, name, type)
       VALUES ($1, $2, 'cascade', 'expense')`,
      [category, owner],
    );
    await pool.query(
      `INSERT INTO cliente.budgets (user_id, category_id, month, limit_cents)
       VALUES ($1, $2, '2026-11-01', 10000)`,
      [owner, category],
    );
    await pool.query('DELETE FROM cliente.categories WHERE id = $1', [category]);

    const remaining = await pool.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM cliente.budgets WHERE category_id = $1',
      [category],
    );
    expect(remaining.rows[0].n).toBe(0);
    await cleanBudgets(pool, [owner]);
  });
});
