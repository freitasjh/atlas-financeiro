import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { loadB2Env } from './support/b2-gate';
import {
  applyClienteMigration,
  applyClienteSql,
  applyClienteTransactionsMigration,
  stripOuterTransaction,
} from './support/migrate';

/**
 * RF-01 — DDL versionada de `cliente.transactions`: 12 colunas congeladas,
 * 2 índices, `GRANT SELECT` exclusivo, RLS `ENABLE`+`FORCE`, policy de leitura
 * sobre `app.cliente_sub` e asserção de contrato. Idempotente por hash e por
 * `IF NOT EXISTS`/`DROP POLICY IF EXISTS`.
 */
const CONTRACT_COLUMNS = [
  'account_id',
  'amount_cents',
  'category_id',
  'created_at',
  'date',
  'description',
  'id',
  'installment_plan_id',
  'is_transfer',
  'reconciled',
  'type',
  'user_id',
];
const MIGRATION_PATH = path.resolve(process.cwd(), 'migrations/004_cliente_transactions.sql');

describe('RF-01 — DDL versionada de cliente.transactions', () => {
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
    await applyClienteTransactionsMigration(pool);
    const raw = stripOuterTransaction(readFileSync(MIGRATION_PATH, 'utf8'));
    await applyClienteSql(pool, raw);

    const probe = await pool.query<{ present: boolean }>(
      "SELECT to_regclass('cliente.transactions') IS NOT NULL AS present",
    );
    expect(probe.rows[0]?.present).toBe(true);
  });

  it('whenColumnsAreInspected_thenExactlyTheFrozenTwelve', async () => {
    const columns = await pool.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
        WHERE table_schema = 'cliente' AND table_name = 'transactions'
        ORDER BY column_name`,
    );
    expect(columns.rows.map((row) => row.column_name)).toEqual(CONTRACT_COLUMNS);
  });

  it('whenIndexesAreInspected_thenListAndUsageIndexesExist', async () => {
    const indexes = await pool.query<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes
        WHERE schemaname = 'cliente' AND tablename = 'transactions'
        ORDER BY indexname`,
    );
    const names = indexes.rows.map((row) => row.indexname);
    expect(names).toContain('ix_transactions_user_list');
    expect(names).toContain('ix_transactions_user_category');
  });

  it('whenRlsIsInspected_thenEnabledAndForcedWithSelectOnlyPolicy', async () => {
    const rel = await pool.query<{ rls: boolean; forced: boolean }>(
      `SELECT relrowsecurity AS rls, relforcerowsecurity AS forced
         FROM pg_class WHERE oid = 'cliente.transactions'::regclass`,
    );
    expect(rel.rows[0]).toEqual({ rls: true, forced: true });

    const policy = await pool.query<{ cmd: string; qual: string }>(
      `SELECT cmd, qual FROM pg_policies
        WHERE schemaname = 'cliente' AND tablename = 'transactions'
          AND policyname = 'transactions_read_own'`,
    );
    expect(policy.rowCount).toBe(1);
    expect(policy.rows[0]?.cmd).toBe('SELECT');
    expect(policy.rows[0]?.qual).toContain('app.cliente_sub');
    expect(policy.rows[0]?.qual).toContain('NULLIF');
  });

  it('whenPrivilegesAreInspected_thenOnlySelectIsGranted', async () => {
    const privileges = await pool.query<{
      can_select: boolean;
      can_insert: boolean;
      can_update: boolean;
      can_delete: boolean;
    }>(
      `SELECT has_table_privilege('cliente_app_role', 'cliente.transactions', 'SELECT') AS can_select,
              has_table_privilege('cliente_app_role', 'cliente.transactions', 'INSERT') AS can_insert,
              has_table_privilege('cliente_app_role', 'cliente.transactions', 'UPDATE') AS can_update,
              has_table_privilege('cliente_app_role', 'cliente.transactions', 'DELETE') AS can_delete`,
    );
    expect(privileges.rows[0]).toEqual({
      can_select: true,
      can_insert: false,
      can_update: false,
      can_delete: false,
    });
  });

  it('whenSqlFileIsRead_thenAdditiveWithSingleSelectGrant', () => {
    const sql = readFileSync(MIGRATION_PATH, 'utf8');
    const grants = sql.match(/^\s*GRANT\b.*$/gim) ?? [];
    expect(grants).toHaveLength(1);
    expect(grants[0]).toMatch(/GRANT SELECT/);
    expect(sql).not.toMatch(/\bDROP\s+TABLE\b/i);
    expect(sql).not.toMatch(/\bDELETE\s+FROM\b/i);
    expect(sql).not.toMatch(/\bTRUNCATE\b/i);
    expect(sql).toMatch(/RAISE EXCEPTION 'cliente\.transactions schema divergente/);
  });
});
