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
 * RF-01 — DDL versionada de `cliente.transactions`: 12 colunas congeladas
 * pela `004` + `split_group_id` (007) + `invoice_id`/`installment_number` (008)
 * + `fitid`/`dedup_hash` (009) = 17 efetivas, 2 índices (+ parciais),
 * `GRANT SELECT` exclusivo no arquivo da `004`, RLS `ENABLE`+`FORCE`,
 * policy de leitura sobre `app.cliente_sub` e asserção de contrato.
 *
 * Transição (SPEC §7.2 / P7): a asserção VIVA "role só tem SELECT" foi superada pela
 * `005`; a sucessora é `transactions-write-migration.spec.ts` (grants de escrita
 * intencionais + policy `transactions_write_own`). A asserção de ARQUIVO da
 * `004` (1 `GRANT SELECT`) permanece aqui. A asserção de 12 colunas da `004`
 * é ponto-no-tempo (avaliada quando a `004` é aplicada); o EFETIVO após a
 * `007` tem 13 colunas — ver `transfer-migration.spec.ts`.
 */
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
    // P7: a asserção de 12 colunas da `004` é ponto-no-tempo — re-aplicar a
    // `004` crua após a `007` (13 colunas) falha alto por design, sem tocar
    // em dados. A idempotência vale pela via guardada (no-op por hash).
    await applyClienteTransactionsMigration(pool);
    const raw = stripOuterTransaction(readFileSync(MIGRATION_PATH, 'utf8'));
    await expect(applyClienteSql(pool, raw)).rejects.toThrow(/schema divergente/);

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
