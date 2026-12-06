import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Pool } from 'pg';
import {
  applyOfxMigration,
  cleanupOfxFixtures,
  ofxTestPool,
} from './support/ofx-fixture';

/** RF-01/COR-01 — DDL aditiva 009, UNIQUE parcial por dono SEM account_id. */
const SQL_009 = path.resolve(process.cwd(), 'migrations/009_cliente_ofx.sql');
const USER_A = randomUUID();
const USER_B = randomUUID();
const HASH = 'e'.repeat(64);

describe('RF-01 — migration aditiva 009', () => {
  let pool: Pool;

  beforeAll(async () => {
    pool = await ofxTestPool();
    await applyOfxMigration(pool);
  });

  afterAll(async () => {
    if (pool) {
      await cleanupOfxFixtures(pool, [USER_A, USER_B]);
      await pool.end();
    }
  });

  it('whenDdlIsApplied_thenColumnsAndCheckExist', async () => {
    const columns = await pool.query<{ column_name: string; is_nullable: string }>(
      `SELECT column_name, is_nullable FROM information_schema.columns
         WHERE table_schema = 'cliente' AND table_name = 'transactions'
           AND column_name IN ('fitid', 'dedup_hash') ORDER BY column_name`,
    );
    expect(columns.rows).toEqual([
      { column_name: 'dedup_hash', is_nullable: 'YES' },
      { column_name: 'fitid', is_nullable: 'YES' },
    ]);
    const check = await pool.query<{ name: string }>(
      `SELECT conname AS name FROM pg_constraint
         WHERE conrelid = 'cliente.transactions'::regclass AND contype = 'c'
           AND conname = 'ck_cliente_transactions_dedup_hash'`,
    );
    expect(check.rows).toEqual([{ name: 'ck_cliente_transactions_dedup_hash' }]);
  });

  it('whenIndexesAreInspected_thenPartialUniqueIsByOwnerOnly', async () => {
    const index = await pool.query<{ indexdef: string }>(
      `SELECT indexdef FROM pg_indexes
         WHERE schemaname = 'cliente' AND tablename = 'transactions'
           AND indexname = 'uq_cliente_transactions_user_dedup_partial'`,
    );
    expect(index.rowCount).toBe(1);
    const definition = index.rows[0]?.indexdef ?? '';
    expect(definition).toContain('CREATE UNIQUE INDEX');
    expect(definition).toContain('(user_id, dedup_hash)');
    expect(definition).toContain('WHERE (dedup_hash IS NOT NULL)');
    expect(definition).not.toContain('account_id');
  });

  it('whenAppliedTwice_thenNoError', async () => {
    await expect(applyOfxMigration(pool)).resolves.toBeUndefined();
  });

  it('whenSameHashIsUsedByTwoOwners_thenBothRowsAreAccepted', async () => {
    for (const user of [USER_A, USER_B]) {
      await pool.query(
        `INSERT INTO cliente.transactions
           (user_id, account_id, amount_cents, type, description, date, reconciled, dedup_hash)
         VALUES ($1, $2, 10, 'expense', 'ofx', '2020-01-02', true, $3)`,
        [user, randomUUID(), HASH],
      );
    }
    const rows = await pool.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM cliente.transactions WHERE dedup_hash = $1',
      [HASH],
    );
    expect(rows.rows[0]?.n).toBe(2);
  });

  it('whenHashIsNull_thenPartialIndexDoesNotBlockRows', async () => {
    const accountId = randomUUID();
    for (let i = 0; i < 2; i += 1) {
      await pool.query(
        `INSERT INTO cliente.transactions
           (user_id, account_id, amount_cents, type, description, date, reconciled, fitid)
         VALUES ($1, $2, 10, 'expense', 'ofx', '2020-01-02', true, $3)`,
        [USER_A, accountId, `FITID-${i}`],
      );
    }
    const rows = await pool.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM cliente.transactions WHERE user_id = $1 AND dedup_hash IS NULL',
      [USER_A],
    );
    expect(rows.rows[0]?.n).toBe(2);
  });

  it('whenSqlFileIsRead_thenAdditiveWithoutBackfillGrantPolicyOrForeignKey', () => {
    const sql = readFileSync(SQL_009, 'utf8');
    expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS fitid text/i);
    expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS dedup_hash text/i);
    expect(sql).toContain('uq_cliente_transactions_user_dedup_partial');
    expect(sql).toMatch(/\(user_id, dedup_hash\)/);
    expect(sql).toMatch(/WHERE dedup_hash IS NOT NULL/);
    expect(sql).not.toMatch(/\bDROP\b|\bDELETE\s+FROM\b|\bTRUNCATE\b|\bINSERT\s+INTO\b|\bUPDATE\b/);
    expect(sql).not.toMatch(/\bGRANT\b|\bPOLICY\b|\bREFERENCES\b|\bFOREIGN KEY\b/i);
    for (const name of [
      '004_cliente_transactions.sql',
      '005_cliente_transactions_escrita.sql',
      '007_cliente_transferencia.sql',
    ]) {
      expect(readFileSync(path.resolve(process.cwd(), 'migrations', name), 'utf8').length).toBeGreaterThan(0);
    }
  });
});
