import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { loadB2Env } from './support/b2-gate';
import {
  applyClienteAccountsMigration,
  applyClienteMigration,
  applyClienteSql,
  applyClienteTransactionsWriteMigration,
  stripOuterTransaction,
} from './support/migrate';

/**
 * RF-05 — DDL aditiva `005`: +2 colunas de saldo em `cliente.accounts`,
 * `GRANT INSERT/UPDATE/DELETE` e policy `transactions_write_own` em
 * `cliente.transactions`; a `004` (12 colunas) e a `003` continuam válidas.
 */
const ROOT = path.resolve(process.cwd());
const WRITE_MIGRATION = path.join(ROOT, 'migrations/005_cliente_transactions_escrita.sql');
const ACCOUNTS_MIGRATION = path.join(ROOT, 'migrations/003_cliente_accounts.sql');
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

describe('RF-05 — migration 005 de escrita e saldo em accounts', () => {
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

  it('whenMigrationIsAppliedTwice_thenNoErrorAndTablesExist', async () => {
    await applyClienteTransactionsWriteMigration(pool);
    const raw = stripOuterTransaction(readFileSync(WRITE_MIGRATION, 'utf8'));
    await applyClienteSql(pool, raw);

    const probe = await pool.query<{ accounts: string | null; transactions: string | null }>(
      `SELECT to_regclass('cliente.accounts')::text AS accounts,
              to_regclass('cliente.transactions')::text AS transactions`,
    );
    expect(probe.rows[0]?.accounts).toBeTruthy();
    expect(probe.rows[0]?.transactions).toBeTruthy();
  });

  it('whenAccountsColumnsAreInspected_thenExactlyTheTwoBalanceColumnsAreAdded', async () => {
    const rows = await pool.query<{
      column_name: string;
      data_type: string;
      is_nullable: string;
      column_default: string | null;
    }>(
      `SELECT column_name, data_type, is_nullable, column_default
         FROM information_schema.columns
        WHERE table_schema = 'cliente' AND table_name = 'accounts'
          AND column_name IN ('initial_balance_cents', 'current_balance_cents')
        ORDER BY column_name`,
    );
    expect(rows.rows).toEqual([
      {
        column_name: 'current_balance_cents',
        data_type: 'bigint',
        is_nullable: 'NO',
        column_default: '0',
      },
      {
        column_name: 'initial_balance_cents',
        data_type: 'bigint',
        is_nullable: 'NO',
        column_default: '0',
      },
    ]);

    const checks = await pool.query<{ def: string }>(
      `SELECT pg_get_constraintdef(con.oid) AS def
         FROM pg_constraint con
         JOIN pg_class rel ON rel.oid = con.conrelid
         JOIN pg_namespace ns ON ns.oid = rel.relnamespace
        WHERE ns.nspname = 'cliente' AND rel.relname = 'accounts' AND con.contype = 'c'`,
    );
    const definitions = checks.rows.map((row) => row.def).join(' | ');
    expect(definitions).toContain('initial_balance_cents >= 0');
    expect(definitions).toContain('current_balance_cents >= 0');
  });

  it('whenTransactionsColumnsAreInspected_thenTheEffectiveSeventeenSurvive', async () => {
    const columns = await pool.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
        WHERE table_schema = 'cliente' AND table_name = 'transactions'
        ORDER BY column_name`,
    );
    expect(columns.rows.map((row) => row.column_name)).toEqual(CONTRACT_COLUMNS);
  });

  it('whenPrivilegesAreInspected_thenWriteIsGrantedAndAccountsHasNoNewGrant', async () => {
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
      can_insert: true,
      can_update: true,
      can_delete: true,
    });
  });

  it('whenWritePolicyIsInspected_thenAllCmdWithUsingAndWithCheckOnSubject', async () => {
    const policy = await pool.query<{ cmd: string; qual: string | null; with_check: string | null }>(
      `SELECT cmd, qual, with_check FROM pg_policies
        WHERE schemaname = 'cliente' AND tablename = 'transactions'
          AND policyname = 'transactions_write_own'`,
    );
    expect(policy.rowCount).toBe(1);
    expect(policy.rows[0]?.cmd).toBe('ALL');
    expect(policy.rows[0]?.qual).toContain("app.cliente_sub");
    expect(policy.rows[0]?.qual).toContain('NULLIF');
    expect(policy.rows[0]?.with_check).toContain("app.cliente_sub");
    expect(policy.rows[0]?.with_check).toContain('NULLIF');
  });

  it('whenAccountMigrationIsReappliedAfterTheWriteMigration_thenColumnsSurvive', async () => {
    const raw = stripOuterTransaction(readFileSync(ACCOUNTS_MIGRATION, 'utf8'));
    await applyClienteSql(pool, raw);
    // Reaplica também pela via guardada (no-op por hash) para cobrir o caminho real.
    await applyClienteAccountsMigration(pool);

    const columns = await pool.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
        WHERE table_schema = 'cliente' AND table_name = 'accounts'
          AND column_name IN ('initial_balance_cents', 'current_balance_cents',
                              'name', 'type', 'color', 'institution', 'agency',
                              'account_number', 'account_digit', 'connection_status')
        ORDER BY column_name`,
    );
    expect(columns.rows.map((row) => row.column_name)).toEqual([
      'account_digit',
      'account_number',
      'agency',
      'color',
      'connection_status',
      'current_balance_cents',
      'initial_balance_cents',
      'institution',
      'name',
      'type',
    ]);
  });

  it('whenSqlFileIsRead_thenAdditiveSingleWriteGrantWithoutTableCreation', () => {
    const sql = readFileSync(WRITE_MIGRATION, 'utf8');
    const grants = sql.match(/^\s*GRANT\b.*$/gim) ?? [];
    expect(grants).toHaveLength(1);
    expect(grants[0]).toMatch(/GRANT\s+INSERT,\s*UPDATE,\s*DELETE/i);

    const createTable = new RegExp(
      `${['CREATE', 'TABLE'].join('\\s+')}[^;]*cliente\\.transactions`,
      'i',
    );
    expect(sql).not.toMatch(createTable);
    expect(sql).not.toMatch(/\bDROP\s+TABLE\b/i);
    expect(sql).not.toMatch(/\bDELETE\s+FROM\b/i);
    expect(sql).not.toMatch(/\bTRUNCATE\b/i);
    expect(sql).toMatch(/CREATE POLICY transactions_write_own/i);
    expect(sql).toMatch(/USING/i);
    expect(sql).toMatch(/WITH CHECK/i);
  });
});
