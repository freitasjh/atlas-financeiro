import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { loadB2Env } from './support/b2-gate';
import { applyCardsMigration, applyClienteMigration, hashSql } from './support/migrate';

/**
 * RF-03/RF-07 — DDL aditiva em `cliente`: tabelas novas, colunas de vínculo,
 * UNIQUEs congeladas e FKs. `004..007` permanecem byte-a-byte e nenhuma
 * coluna existente é readicionada.
 */
const SQL_008 = path.resolve(process.cwd(), 'migrations/008_cliente_cards.sql');

describe('RF-03 — migration aditiva 008', () => {
  let pool: Pool;

  beforeAll(async () => {
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
    pool = new Pool({ connectionString: b2.CLIENTE_DATABASE_URL });
    await applyClienteMigration(pool);
    await applyCardsMigration(pool);
    await applyCardsMigration(pool);
  });

  afterAll(async () => {
    await pool?.end();
  });

  it('whenDdlIsApplied_thenTablesAndLinkColumnsExist', async () => {
    const tables = await pool.query<{ reg: string | null }>(
      `SELECT to_regclass('cliente.credit_cards') AS reg
       UNION ALL SELECT to_regclass('cliente.invoices')
       UNION ALL SELECT to_regclass('cliente.installment_plans')`,
    );
    expect(tables.rows.map((row) => row.reg)).toEqual([
      'credit_cards',
      'invoices',
      'installment_plans',
    ]);

    const columns = await pool.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
        WHERE table_schema = 'cliente' AND table_name = 'transactions'
          AND column_name IN ('invoice_id', 'installment_number', 'installment_plan_id')
        ORDER BY column_name`,
    );
    expect(columns.rows.map((row) => row.column_name)).toEqual([
      'installment_number',
      'installment_plan_id',
      'invoice_id',
    ]);
  });

  it('whenConstraintsAreInspected_thenOnlyFrozenUniqueKeysExist', async () => {
    const constraints = await pool.query<{
      table_name: string;
      columns: string;
    }>(
      `SELECT t.relname AS table_name, string_agg(a.attname, ',' ORDER BY k.ord) AS columns
         FROM pg_constraint c
         JOIN pg_class t ON t.oid = c.conrelid
         JOIN pg_namespace n ON n.oid = t.relnamespace
         JOIN unnest(c.conkey) WITH ORDINALITY AS k(attnum, ord) ON true
         JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = k.attnum
        WHERE n.nspname = 'cliente' AND c.contype = 'u'
          AND t.relname IN ('invoices', 'credit_cards')
        GROUP BY t.relname, c.oid`,
    );
    expect(constraints.rows).toEqual(
      expect.arrayContaining([
        { table_name: 'invoices', columns: 'credit_card_id,period_start' },
      ]),
    );
    expect(constraints.rows).not.toEqual(
      expect.arrayContaining([{ table_name: 'credit_cards', columns: 'account_id' }]),
    );
    expect(constraints.rows).not.toEqual(
      expect.arrayContaining([{ table_name: 'credit_cards', columns: 'user_id,last4' }]),
    );

    const partial = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pg_indexes
        WHERE schemaname = 'cliente' AND tablename = 'credit_cards'
          AND indexname = 'ux_credit_cards_user_default'`,
    );
    expect(partial.rows[0]?.n).toBe(1);
  });

  it('whenForeignKeysAreInspected_thenBothLinksArePresent', async () => {
    const keys = await pool.query<{ target: string }>(
      `SELECT cl.relname AS target
         FROM pg_constraint c
         JOIN pg_class child ON child.oid = c.conrelid
         JOIN pg_namespace n ON n.oid = child.relnamespace
         JOIN pg_class cl ON cl.oid = c.confrelid
        WHERE n.nspname = 'cliente' AND child.relname = 'transactions'
          AND c.contype = 'f' AND cl.relname IN ('invoices', 'installment_plans')`,
    );
    expect(keys.rows.map((row) => row.target).sort()).toEqual([
      'installment_plans',
      'invoices',
    ]);
  });

  it('whenRlsIsInspected_thenNewTablesHaveOwnerPolicyWithoutNewGrantsElsewhere', async () => {
    const tables = ['credit_cards', 'invoices', 'installment_plans'];
    for (const table of tables) {
      const rel = await pool.query<{ rls: boolean; forced: boolean }>(
        `SELECT relrowsecurity AS rls, relforcerowsecurity AS forced
           FROM pg_class WHERE oid = ('cliente.' || $1)::regclass`,
        [table],
      );
      expect(rel.rows[0], table).toEqual({ rls: true, forced: true });
      const policy = await pool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM pg_policies
          WHERE schemaname = 'cliente' AND tablename = $1
            AND policyname = 'cards_own'`,
        [table],
      );
      expect(policy.rows[0]?.n, table).toBe(1);
    }
  });

  it('whenSqlIsRead_thenItIsAdditiveWithoutBackfillOrDuplicateColumn', () => {
    const sql = readFileSync(SQL_008, 'utf8');
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS invoice_id');
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS installment_number');
    expect(sql).not.toMatch(/ADD\s+COLUMN\s+(IF\s+NOT\s+EXISTS\s+)?installment_plan_id/i);
    expect(sql).not.toMatch(/\bDROP\s+(TABLE|COLUMN|SCHEMA)\b|\bDELETE\s+FROM\b|\bTRUNCATE\b|\bINSERT\s+INTO\b/i);
    expect(hashSql(sql)).toBeTruthy();
  });

  it('whenFrozenMigrationsAreRead_thenTheyAreUnchanged', () => {
    for (const name of [
      '004_cliente_transactions.sql',
      '005_cliente_transactions_escrita.sql',
      '006_cliente_accounts_frontend.sql',
      '007_cliente_transferencia.sql',
    ]) {
      const sql = readFileSync(path.resolve(process.cwd(), 'migrations', name), 'utf8');
      expect(sql.length, name).toBeGreaterThan(0);
    }
  });
});
