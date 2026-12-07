import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadControlPlaneDatabaseUrl } from './support/env';
import {
  applyControlPlaneMigration,
  controlPlaneMigrationSql,
} from './support/migrate';

const CONTROL_PLANE_URL = loadControlPlaneDatabaseUrl();

const TABLES = [
  'control_plane.operators',
  'control_plane.operator_refresh_families',
  'control_plane.operator_refresh_tokens',
  'control_plane.operator_revocations',
  'control_plane.operator_mfa_secrets',
  'control_plane.operator_mfa_challenges',
] as const;

describe.skipIf(!CONTROL_PLANE_URL)('migration 012 do control-plane (RF-02)', () => {
  let pool: Pool;

  beforeAll(async () => {
    pool = new Pool({ connectionString: CONTROL_PLANE_URL });
    await applyControlPlaneMigration(pool);
  });

  afterAll(async () => {
    await pool?.end();
  });

  it('when012Applied_thenAllTablesExist', async () => {
    for (const table of TABLES) {
      const result = await pool.query('SELECT to_regclass($1) AS reg', [table]);
      expect(result.rows[0]?.reg, `${table} ausente`).toBe(table);
    }
  });

  it('whenMfaSecretsInspected_thenKeyIdAndOneVerifiedFactorInvariant', async () => {
    const columns = await pool.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'control_plane' AND table_name = 'operator_mfa_secrets'`,
    );    const names = columns.rows.map((row: { column_name: string }) => row.column_name);
    for (const column of ['key_id', 'secret_ciphertext', 'iv', 'tag', 'algorithm', 'digits', 'period', 'last_used_step', 'verified_at']) {
      expect(names, `coluna ${column}`).toContain(column);
    }
    const constraints = await pool.query(
      `SELECT constraint_name FROM information_schema.table_constraints
       WHERE table_schema = 'control_plane' AND table_name = 'operator_mfa_secrets'`,
    );
    expect(constraints.rows.map((row: { constraint_name: string }) => row.constraint_name)).toContain(
      'operator_mfa_secrets_pkey',
    );
    const indexes = await pool.query(
      `SELECT indexname, indexdef FROM pg_indexes
       WHERE schemaname = 'control_plane' AND tablename = 'operator_mfa_secrets'`,
    );
    const oneVerified = indexes.rows.find(
      (row: { indexname: string }) => row.indexname === 'operator_mfa_secrets_one_verified_idx',
    );
    expect(oneVerified?.indexdef).toMatch(/UNIQUE/);
    expect(oneVerified?.indexdef).toMatch(/WHERE \(verified_at IS NOT NULL\)/);
  });

  it('whenRefreshFamilyInspected_thenSessionMfaProofColumnExists', async () => {
    const columns = await pool.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'control_plane' AND table_name = 'operator_refresh_families'`,
    );
    expect(columns.rows.map((row: { column_name: string }) => row.column_name)).toContain(
      'mfa_verified_em',
    );
  });

  it('whenRlsInspected_thenForceEnabledAndPolicyUsesControlPlaneSub', async () => {
    for (const table of TABLES) {
      const [, name] = table.split('.');
      const rls = await pool.query(
        `SELECT relrowsecurity, relforcerowsecurity FROM pg_class
         WHERE oid = $1::regclass`,
        [table],
      );
      expect(rls.rows[0]?.relrowsecurity, `${name} ENABLE`).toBe(true);
      expect(rls.rows[0]?.relforcerowsecurity, `${name} FORCE`).toBe(true);
      const policies = await pool.query(
        `SELECT policyname, roles FROM pg_policies WHERE schemaname = 'control_plane' AND tablename = $1`,
        [name],
      );
      expect(policies.rows.length, `${name} policy`).toBeGreaterThanOrEqual(1);
      expect(JSON.stringify(policies.rows)).toContain('control_plane_app_role');
    }
    const policyDef = await pool.query(
      `SELECT qual FROM pg_policies WHERE schemaname = 'control_plane' AND tablename = 'operators'`,
    );
    expect(policyDef.rows[0]?.qual).toContain('app.control_plane_sub');
  });

  it('whenFunctionsInspected_thenNarrowSecurityDefinerWithFixedSearchPath', async () => {
    const functions = await pool.query(
      `SELECT p.proname, p.prosecdef, p.proconfig
       FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'control_plane' AND p.proname IN ('sub_por_email', 'sub_por_hash_refresh')`,
    );
    expect(functions.rows.map((row: { proname: string }) => row.proname).sort()).toEqual([
      'sub_por_email',
      'sub_por_hash_refresh',
    ]);
    for (const row of functions.rows) {
      expect(row.prosecdef, `${row.proname} SECURITY DEFINER`).toBe(true);
      expect(JSON.stringify(row.proconfig), `${row.proname} search_path`).toContain('search_path=control_plane, pg_temp');
    }
  });

  it('when012AppliedTwice_thenIdempotentNoop', async () => {
    const sql = controlPlaneMigrationSql();
    await pool.query(sql);
    const tables = await pool.query(
      `SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'control_plane'`,
    );
    expect(tables.rows[0].n).toBeGreaterThanOrEqual(TABLES.length);
  });

  it('whenLegacyMigrationsInspected_then012TargetsOnlyControlPlane', () => {
    const migrations = readdirSync(path.resolve(process.cwd(), 'migrations'))
      .filter((name) => name.endsWith('.sql'))
      .sort();
    const controlPlane = migrations.filter((name) => name.startsWith('012'));
    expect(controlPlane).toEqual(['012_control_plane_auth.sql']);
    const runner = readFileSync(path.resolve(process.cwd(), '../scripts/migrate-dev.sh'), 'utf8');
    // 012 é pulada no laço do cliente e aplicada no URL do control-plane.
    expect(runner).toContain('012_control_plane_auth.sql');
    expect(runner).toContain('CONTROL_PLANE_DATABASE_URL');
    const loopBlock = runner.slice(0, runner.indexOf('012_control_plane_auth.sql (control-plane)'));
    expect(loopBlock).toMatch(/continue/);
  });
});
