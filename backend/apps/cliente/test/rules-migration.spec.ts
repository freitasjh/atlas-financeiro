import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { getTableColumns, getTableName } from 'drizzle-orm';
import { rules } from '../src/rules/adapters/pg/rules.schema';
import { loadB2Env } from './support/b2-gate';
import { applyClienteMigration, applyRulesMigration } from './support/migrate';

const ROOT = path.resolve(process.cwd(), '..');
const MIGRATION = path.resolve(process.cwd(), 'migrations/017_cliente_rules.sql');

/** Migrations legadas: tudo antes da 017 + todo o schema Supabase congelado. */
const FROZEN = [
  ...readdirSync(path.resolve(process.cwd(), 'migrations'))
    .filter((name) => name.endsWith('.sql') && name < '017')
    .map((name) => `backend/migrations/${name}`),
  ...readdirSync(path.resolve(ROOT, 'supabase/migrations'))
    .filter((name) => name.endsWith('.sql'))
    .map((name) => `supabase/migrations/${name}`),
];

const OWNER = randomUUID();

/**
 * RF-06 / D-05 — DDL aditiva de `cliente.rules`: colunas congeladas, CHECK de
 * keyword, índice da ordem, RLS forçada com policy por GUC, grant só de
 * leitura, 0 FK cross-schema, 0 dado e migrations legadas byte-a-byte.
 */
describe('RF-06 — migration 017_cliente_rules.sql (aditiva, idempotente)', () => {
  let pool: Pool;

  beforeAll(async () => {
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
    pool = new Pool({ connectionString: b2.CLIENTE_DATABASE_URL });
    await applyClienteMigration(pool);
    await applyRulesMigration(pool);
    await applyRulesMigration(pool);
  });

  afterAll(async () => {
    if (pool) {
      await pool.query('DELETE FROM cliente.rules WHERE user_id = $1::uuid', [OWNER]);
      await pool.end();
    }
  });

  it('whenMigrationApplied_thenRulesTableHasFrozenColumns', async () => {
    const table = await pool.query<{ reg: string | null; schema: string | null }>(
      `SELECT to_regclass('cliente.rules')::text AS reg,
              (SELECT n.nspname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE c.oid = 'cliente.rules'::regclass) AS schema`,
    );
    expect(table.rows[0].reg).toMatch(/^(?:cliente\.)?rules$/);
    expect(table.rows[0].schema).toBe('cliente');

    const columns = await pool.query<{ column_name: string; data_type: string }>(
      `SELECT column_name, data_type FROM information_schema.columns
        WHERE table_schema = 'cliente' AND table_name = 'rules' ORDER BY column_name`,
    );
    expect(columns.rows.map((row) => [row.column_name, row.data_type])).toEqual([
      ['created_at', 'timestamp with time zone'],
      ['id', 'uuid'],
      ['keyword', 'text'],
      ['priority', 'integer'],
      ['target_category_id', 'uuid'],
      ['user_id', 'uuid'],
    ]);
  });

  it('whenDrizzleSchemaInspected_thenMirrorsDdlWithoutOwnDdl', () => {
    expect(getTableName(rules)).toBe('rules');
    expect(Object.keys(getTableColumns(rules)).sort()).toEqual([
      'createdAt',
      'id',
      'keyword',
      'priority',
      'targetCategoryId',
      'userId',
    ]);
    const columns = getTableColumns(rules);
    expect(columns.userId.name).toBe('user_id');
    expect(columns.targetCategoryId.name).toBe('target_category_id');
  });

  it('whenKeywordInserted_thenCheckEnforcesTrimmedLengthOneTo120', async () => {
    const insert = (keyword: string) =>
      pool.query(
        `INSERT INTO cliente.rules (user_id, keyword, target_category_id)
         VALUES ($1::uuid, $2::text, $3::uuid)`,
        [OWNER, keyword, randomUUID()],
      );

    await expect(insert('   ')).rejects.toThrow(/keyword/);
    await expect(insert('x'.repeat(121))).rejects.toThrow(/keyword/);
    await expect(insert(`  ${'x'.repeat(120)}  `)).resolves.toBeDefined();
  });

  it('whenIndexInspected_thenCoversOwnerPriorityKeywordInOrder', async () => {
    const index = await pool.query<{ indexname: string; columns: string }>(
      `SELECT i.relname AS indexname,
              string_agg(a.attname, ',' ORDER BY k.ord) AS columns
         FROM pg_index x
         JOIN pg_class i ON i.oid = x.indexrelid
         JOIN pg_class t ON t.oid = x.indrelid
         JOIN pg_namespace n ON n.oid = t.relnamespace
         JOIN unnest(x.indkey) WITH ORDINALITY AS k(attnum, ord) ON true
         JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = k.attnum
        WHERE n.nspname = 'cliente' AND t.relname = 'rules'
          AND NOT x.indisprimary
        GROUP BY i.relname`,
    );
    expect(index.rows).toEqual([
      { indexname: 'ix_rules_user_priority_keyword', columns: 'user_id,priority,keyword' },
    ]);
  });

  it('whenRlsInspected_thenEnableForceAndGucPolicyWithoutAuthUid', async () => {
    const table = await pool.query<{ relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `SELECT relrowsecurity, relforcerowsecurity FROM pg_class
        WHERE oid = 'cliente.rules'::regclass`,
    );
    expect(table.rows[0]).toMatchObject({ relrowsecurity: true, relforcerowsecurity: true });

    const policies = await pool.query<{
      policyname: string;
      roles: string[];
      cmd: string;
      qual: string;
      with_check: string | null;
    }>(
      `SELECT policyname, roles, cmd, qual, with_check FROM pg_policies
        WHERE schemaname = 'cliente' AND tablename = 'rules'`,
    );
    expect(policies.rows).toHaveLength(1);
    const policy = policies.rows[0];
    expect(policy.policyname).toBe('rules_own');
    expect(policy.roles).toContain('cliente_app_role');
    expect(policy.cmd).toBe('SELECT');
    expect(policy.qual).toContain('app.cliente_sub');
    expect(policy.qual).toContain('user_id');
    expect(policy.qual).not.toContain('auth.uid');
    expect(policy.with_check).toBeNull();
  });

  it('whenAclInspected_thenRuntimeOnlyReads', async () => {
    const grants = await pool.query<{ privilege_type: string }>(
      `SELECT privilege_type FROM information_schema.role_table_grants
        WHERE table_schema = 'cliente' AND table_name = 'rules'
          AND grantee = 'cliente_app_role' ORDER BY privilege_type`,
    );
    expect(grants.rows.map((row) => row.privilege_type)).toEqual(['SELECT']);
  });

  it('whenConstraintsInspected_thenNoForeignKeyAtAll', async () => {
    const foreignKeys = await pool.query<{ conname: string; def: string }>(
      `SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint
        WHERE conrelid = 'cliente.rules'::regclass AND contype = 'f'`,
    );
    expect(foreignKeys.rows).toEqual([]);

    const checks = await pool.query<{ def: string }>(
      `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
        WHERE conrelid = 'cliente.rules'::regclass AND contype = 'c'`,
    );
    expect(checks.rows.some((row) => /btrim|trim/i.test(row.def) && row.def.includes('120'))).toBe(
      true,
    );
  });

  it('whenMigrationSourceRead_thenAdditiveWithoutDataOrLegacyCoupling', () => {
    const sql = readFileSync(MIGRATION, 'utf8');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS cliente.rules');
    expect(sql).toContain('CREATE INDEX IF NOT EXISTS ix_rules_user_priority_keyword');
    expect(sql).toContain('DROP POLICY IF EXISTS rules_own');
    expect(sql).not.toContain('auth.uid()');
    expect(sql).not.toContain('public.');
    expect(sql).not.toMatch(/INSERT\s+INTO/i);
    expect(sql).not.toMatch(/CREATE\s+(OR\s+REPLACE\s+)?FUNCTION/i);
    expect(sql).not.toMatch(/DROP\s+(COLUMN|TABLE|SCHEMA)/i);
    expect(sql).not.toMatch(/TRUNCATE/i);

    const diff = execFileSync('git', ['diff', '--', ...FROZEN], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    expect(diff, 'migrations legadas byte-a-byte').toBe('');
  });
});
