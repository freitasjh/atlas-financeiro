import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { loadB2Env } from './support/b2-gate';
import {
  applyClienteAccountsFrontendMigration,
  applyClienteMigration,
  applyClienteSql,
  stripOuterTransaction,
} from './support/migrate';

/**
 * RF-02 — DDL aditiva `006`: `cliente.accounts` chega a 13 colunas (8 novas +
 * default de `id` + índice), com CHECK de `type`/`connection_status`; `003`/`005`
 * permanecem intactas e nenhum grant/policy novo é emitido.
 */
const ROOT = path.resolve(process.cwd());
const FRONTEND_MIGRATION = path.join(ROOT, 'migrations/006_cliente_accounts_frontend.sql');
const ACCOUNTS_MIGRATION = path.join(ROOT, 'migrations/003_cliente_accounts.sql');
const BALANCE_MIGRATION = path.join(ROOT, 'migrations/005_cliente_transactions_escrita.sql');

const COLUMNS_13 = [
  'account_digit',
  'account_number',
  'agency',
  'color',
  'connection_status',
  'current_balance_cents',
  'id',
  'initial_balance_cents',
  'institution',
  'is_default',
  'name',
  'type',
  'user_id',
];
const COLUMNS_8 = [
  'account_digit',
  'account_number',
  'agency',
  'color',
  'connection_status',
  'institution',
  'name',
  'type',
];

function git(args: string[]): string {
  return execFileSync('git', args, {
    cwd: path.resolve(ROOT, '..'),
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

describe('RF-02 — migration 006 de accounts frontend', () => {
  let pool: Pool;

  async function columnNames(table = 'accounts'): Promise<string[]> {
    const rows = await pool.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
        WHERE table_schema = 'cliente' AND table_name = $1
        ORDER BY column_name`,
      [table],
    );
    return rows.rows.map((row) => row.column_name);
  }

  beforeAll(async () => {
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
    pool = new Pool({ connectionString: b2.CLIENTE_DATABASE_URL });
    await applyClienteMigration(pool);
  });

  afterAll(async () => {
    await pool?.end();
  });

  it('whenMigrationIsAppliedTwice_thenNoErrorAndThirteenColumns', async () => {
    await applyClienteAccountsFrontendMigration(pool);
    const raw = stripOuterTransaction(readFileSync(FRONTEND_MIGRATION, 'utf8'));
    await applyClienteSql(pool, raw);

    expect(await columnNames()).toEqual(COLUMNS_13);
  });

  it('whenNewColumnsAreInspected_thenTypesDefaultsAndNullabilityMatchTheSpec', async () => {
    const rows = await pool.query<{
      column_name: string;
      data_type: string;
      is_nullable: string;
      column_default: string | null;
    }>(
      `SELECT column_name, data_type, is_nullable, column_default
         FROM information_schema.columns
        WHERE table_schema = 'cliente' AND table_name = 'accounts'
          AND column_name = ANY($1::text[])
        ORDER BY column_name`,
      [COLUMNS_8],
    );
    const byName = new Map(rows.rows.map((row) => [row.column_name, row]));
    expect(byName.get('name')).toMatchObject({ data_type: 'text', is_nullable: 'NO' });
    expect(byName.get('name')?.column_default).toContain("''");
    expect(byName.get('type')).toMatchObject({ data_type: 'text', is_nullable: 'NO' });
    expect(byName.get('type')?.column_default).toContain('checking');
    expect(byName.get('connection_status')).toMatchObject({
      data_type: 'text',
      is_nullable: 'NO',
    });
    expect(byName.get('connection_status')?.column_default).toContain('manual');
    for (const nullable of [
      'color',
      'institution',
      'agency',
      'account_number',
      'account_digit',
    ]) {
      expect(byName.get(nullable), nullable).toMatchObject({
        data_type: 'text',
        is_nullable: 'YES',
      });
    }

    const id = await pool.query<{ column_default: string | null }>(
      `SELECT column_default FROM information_schema.columns
        WHERE table_schema = 'cliente' AND table_name = 'accounts' AND column_name = 'id'`,
    );
    expect(id.rows[0]?.column_default).toContain('gen_random_uuid');
  });

  it('whenChecksAreInspected_thenSixTypesFourStatusesAndTwoNonNegativeBalances', async () => {
    const rows = await pool.query<{ conname: string; def: string }>(
      `SELECT conname, pg_get_constraintdef(con.oid) AS def
         FROM pg_constraint con
         JOIN pg_class rel ON rel.oid = con.conrelid
         JOIN pg_namespace ns ON ns.oid = rel.relnamespace
        WHERE ns.nspname = 'cliente' AND rel.relname = 'accounts' AND contype = 'c'`,
    );
    const definitions = rows.rows.map((row) => row.def);
    const typeCheck = rows.rows.find((row) => row.conname === 'accounts_type_check')?.def;
    const statusCheck = rows.rows.find(
      (row) => row.conname === 'accounts_connection_status_check',
    )?.def;
    expect(typeCheck, 'CHECK de type').toBeTruthy();
    for (const value of [
      'checking',
      'savings',
      'cash',
      'investment',
      'wallet',
      'physical_cash',
    ]) {
      expect(typeCheck).toContain(`'${value}'`);
    }
    expect(statusCheck, 'CHECK de connection_status').toBeTruthy();
    for (const value of ['connected', 'syncing', 'error', 'manual']) {
      expect(statusCheck).toContain(`'${value}'`);
    }
    expect(definitions.join(' | ')).toContain('initial_balance_cents >= 0');
    expect(definitions.join(' | ')).toContain('current_balance_cents >= 0');
  });

  it('whenIndexIsInspected_thenOwnerNameIndexExistsAlongsideThePartialDefault', async () => {
    const rows = await pool.query<{ indexname: string; indexdef: string }>(
      `SELECT indexname, indexdef FROM pg_indexes
        WHERE schemaname = 'cliente' AND tablename = 'accounts'`,
    );
    const byName = new Map(rows.rows.map((row) => [row.indexname, row.indexdef]));
    expect(byName.get('ix_accounts_user_name')).toMatch(/\(user_id, name\)/);
    expect(byName.get('ux_accounts_user_default')).toMatch(/WHERE is_default/);
  });

  it('whenFrontendMigrationIsReapplied_thenTheEightColumnsAndIndexSurvive', async () => {
    // A reaplicação bruta da `003` roda uma única vez na suíte
    // (`transactions-write-migration.spec.ts`), serializada com o DDL real;
    // aqui cobrimos a idempotência da `006` e a ausência de DROP no arquivo base.
    const base = readFileSync(ACCOUNTS_MIGRATION, 'utf8');
    expect(base).not.toMatch(/\bDROP\s+(?:TABLE|COLUMN)\b/i);
    await applyClienteAccountsFrontendMigration(pool);

    expect(await columnNames()).toEqual(COLUMNS_13);
    const index = await pool.query(
      `SELECT 1 FROM pg_indexes WHERE schemaname = 'cliente' AND tablename = 'accounts'
        AND indexname = 'ix_accounts_user_name'`,
    );
    expect(index.rowCount).toBe(1);
  });

  it('whenSqlFileIsRead_thenNoTableCreationGrantPolicyOrDataRemovalExists', () => {
    const sql = readFileSync(FRONTEND_MIGRATION, 'utf8');
    const code = sql.replace(/^\s*--.*$/gm, '');
    expect(sql).toMatch(/ALTER COLUMN id SET DEFAULT gen_random_uuid\(\)/i);
    expect(sql).toMatch(/CREATE INDEX IF NOT EXISTS ix_accounts_user_name/i);
    expect(code).not.toMatch(/\bGRANT\b/i);
    expect(code).not.toMatch(/\bCREATE POLICY\b/i);
    expect(code).not.toMatch(/\bDROP\s+(?:TABLE|COLUMN|POLICY)\b/i);
    expect(code).not.toMatch(/\bDELETE\s+FROM\b/i);
    expect(code).not.toMatch(/\bTRUNCATE\b/i);
    expect(code).not.toMatch(/(?:CREATE\s+TABLE)[^;]*cliente\.accounts/i);
  });

  it('whenBaseMigrationsAreCompared_then003And005HaveNoWorkingTreeChange', () => {
    const changed = git([
      'diff',
      '--name-only',
      '--',
      'backend/migrations/003_cliente_accounts.sql',
      'backend/migrations/005_cliente_transactions_escrita.sql',
    ]).trim();
    expect(changed).toBe('');
    expect(readFileSync(BALANCE_MIGRATION, 'utf8')).toContain('initial_balance_cents');
  });
});
