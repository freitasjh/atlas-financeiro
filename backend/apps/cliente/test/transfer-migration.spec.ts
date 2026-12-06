import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { loadB2Env } from './support/b2-gate';
import {
  applyClienteMigration,
  applyClienteSql,
  applyClienteTransferMigration,
  stripOuterTransaction,
} from './support/migrate';

/**
 * RF-01 — DDL aditiva `007_cliente_transferencia.sql` (prova local, não produção;
 * E2 aberto): somente `split_group_id uuid NULL` + índice parcial
 * `(user_id, split_group_id) WHERE split_group_id IS NOT NULL`; `004`/`005`/`006`
 * byte-a-byte; 0 grant/policy novo (table-level da 004/005 cobre); 17 colunas
 * efetivas = 12 da `004` ∪ `{split_group_id}` (007) ∪ `008`/`009`.
 */
const ROOT = path.resolve(process.cwd());
const MIGRATION_007 = path.join(ROOT, 'migrations/007_cliente_transferencia.sql');
const MIGRATION_004 = path.join(ROOT, 'migrations/004_cliente_transactions.sql');
const MIGRATION_005 = path.join(ROOT, 'migrations/005_cliente_transactions_escrita.sql');
const MIGRATION_006 = path.join(ROOT, 'migrations/006_cliente_accounts_frontend.sql');
const CONTRACT_COLUMNS = [
  'account_id',
  'amount_cents',
  'category_id',
  'created_at',
  'date',
  'dedup_hash',
  'description',
  'fitid',
  'id',
  'installment_number',
  'installment_plan_id',
  'invoice_id',
  'is_transfer',
  'reconciled',
  'split_group_id',
  'type',
  'user_id',
];

describe('RF-01 — DDL 007 de transferência', () => {
  let pool: Pool;

  beforeAll(async () => {
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
    pool = new Pool({ connectionString: b2.CLIENTE_DATABASE_URL });
    await applyClienteMigration(pool);
  });

  afterAll(async () => {
    await pool?.end();
  });

  it('whenMigrationIsAppliedTwice_thenNoErrorAndTableExists', async () => {
    await applyClienteTransferMigration(pool);
    const raw = stripOuterTransaction(readFileSync(MIGRATION_007, 'utf8'));
    await applyClienteSql(pool, raw);

    const probe = await pool.query<{ present: boolean }>(
      "SELECT to_regclass('cliente.transactions') IS NOT NULL AS present",
    );
    expect(probe.rows[0]?.present).toBe(true);
  });

  it('whenColumnsAreInspected_thenExactlyTheEffectiveSeventeen', async () => {
    const columns = await pool.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
        WHERE table_schema = 'cliente' AND table_name = 'transactions'
        ORDER BY column_name`,
    );
    expect(columns.rows.map((row) => row.column_name)).toEqual(CONTRACT_COLUMNS);
  });

  it('whenSplitGroupColumnIsInspected_thenNullableUuidWithoutDefaultOrConstraints', async () => {
    const column = await pool.query<{
      data_type: string;
      is_nullable: string;
      column_default: string | null;
    }>(
      `SELECT data_type, is_nullable, column_default
         FROM information_schema.columns
        WHERE table_schema = 'cliente' AND table_name = 'transactions'
          AND column_name = 'split_group_id'`,
    );
    expect(column.rowCount).toBe(1);
    expect(column.rows[0]).toEqual({ data_type: 'uuid', is_nullable: 'YES', column_default: null });

    const checks = await pool.query<{ def: string }>(
      `SELECT pg_get_constraintdef(con.oid) AS def
         FROM pg_constraint con
         JOIN pg_class rel ON rel.oid = con.conrelid
         JOIN pg_namespace ns ON ns.oid = rel.relnamespace
        WHERE ns.nspname = 'cliente' AND rel.relname = 'transactions'
          AND con.contype IN ('c', 'u', 'f')
          AND pg_get_constraintdef(con.oid) ILIKE '%split_group_id%'`,
    );
    expect(checks.rows).toEqual([]);
  });

  it('whenPartialIndexIsInspected_thenUserPlusSplitGroupWithPredicate', async () => {
    const index = await pool.query<{ indexdef: string }>(
      `SELECT indexdef FROM pg_indexes
        WHERE schemaname = 'cliente' AND tablename = 'transactions'
          AND indexname = 'ix_transactions_user_split_group'`,
    );
    expect(index.rowCount).toBe(1);
    expect(index.rows[0]?.indexdef).toContain('user_id');
    expect(index.rows[0]?.indexdef).toContain('split_group_id');
    expect(index.rows[0]?.indexdef).toMatch(/WHERE\s+\(split_group_id\s+IS\s+NOT\s+NULL\)/i);
  });

  it('whenSqlFileIsRead_thenAdditiveWithoutGrantsPoliciesOrDrops', () => {
    const sql = readFileSync(MIGRATION_007, 'utf8');
    const statements = sql
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('--'))
      .join('\n');
    expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS split_group_id uuid/i);
    expect(statements).not.toMatch(/CREATE\s+TABLE/i);
    expect(statements).not.toMatch(/^\s*GRANT\b/im);
    expect(statements).not.toMatch(/CREATE\s+POLICY/i);
    expect(statements).not.toMatch(/DROP\s+POLICY/i);
    expect(statements).not.toMatch(/\bDROP\s+(TABLE|COLUMN|INDEX)\b/i);
    expect(statements).not.toMatch(/\bDELETE\s+FROM\b/i);
    expect(statements).not.toMatch(/\bTRUNCATE\b/i);
    expect(statements).not.toMatch(/ADD COLUMN[^;]*NOT NULL/i);
    expect(statements).not.toMatch(/UNIQUE/i);
    expect(statements).not.toMatch(/REFERENCES/i);
    expect(statements).not.toMatch(/CHECK/i);
  });

  it('whenOlderMigrationsAreRead_thenNoSplitGroupOutside007', () => {
    for (const file of [MIGRATION_004, MIGRATION_005, MIGRATION_006]) {
      const sql = readFileSync(file, 'utf8');
      expect(sql, path.basename(file)).not.toMatch(/split_group_id/i);
    }
  });

  it('whenRepositoryIsScanned_thenCreateTableLivesOnlyInMigration004', () => {
    const hits: string[] = [];
    for (const file of [MIGRATION_007, MIGRATION_005, MIGRATION_006]) {
      if (/CREATE\s+TABLE[^;]*cliente\.transactions/i.test(readFileSync(file, 'utf8'))) {
        hits.push(path.basename(file));
      }
    }
    expect(hits).toEqual([]);
  });
});
