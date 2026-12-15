import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadControlPlaneDatabaseUrl } from './support/env';
import {
  applyControlPlaneMigration,
  applyRecoveryCodesMigration,
  recoveryMigrationSql,
} from './support/migrate';

/**
 * IT da migration 015 (RF-05): aplica 2× idempotente, catálogo/RLS/grants
 * conferem com SPEC §5.2, RLS morde sob papel da app, 0 dado criado.
 * PG local de staging; E2 aberto; 0 afirmação de produção.
 */
const CONTROL_PLANE_URL = loadControlPlaneDatabaseUrl();

describe.skipIf(!CONTROL_PLANE_URL)('migration 015 recovery-codes (RF-05)', () => {
  let pool: Pool;
  const sub = randomUUID();
  const otherSub = randomUUID();

  beforeAll(async () => {
    pool = new Pool({ connectionString: CONTROL_PLANE_URL });
    await applyControlPlaneMigration(pool);
    await applyRecoveryCodesMigration(pool);
    await applyRecoveryCodesMigration(pool);
    // Segunda aplicação crua do SQL (idempotência física fora do guard).
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(recoveryMigrationSql());
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    for (const [s, email] of [
      [sub, `mig015-${sub.slice(0, 8)}@atlas.test`],
      [otherSub, `mig015-${otherSub.slice(0, 8)}@atlas.test`],
    ]) {
      await pool.query(
        `INSERT INTO control_plane.operators (sub, email, password_hash, role)
         VALUES ($1, $2, 'x', 'super_admin') ON CONFLICT (sub) DO NOTHING`,
        [s, email],
      );
    }
  });

  afterAll(async () => {
    if (!pool) return;
    await pool.query('DELETE FROM control_plane.operator_recovery_audit WHERE sub = ANY($1)', [[sub, otherSub]]);
    await pool.query('DELETE FROM control_plane.operators WHERE sub = ANY($1)', [[sub, otherSub]]);
    await pool.end();
  });

  it('whenCatalogInspected_thenFourTablesForceRlsPoliciesAndMinimalGrants', async () => {
    const tables = await pool.query(
      `SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class
       WHERE relnamespace = 'control_plane'::regnamespace
         AND relname = ANY($1) ORDER BY relname`,
      [[
        'operator_recovery_code_sets',
        'operator_recovery_codes',
        'operator_recovery_attempts',
        'operator_recovery_audit',
      ]],
    );
    expect(tables.rows).toHaveLength(4);
    for (const row of tables.rows) {
      expect(row.relrowsecurity).toBe(true);
      expect(row.relforcerowsecurity).toBe(true);
    }

    const policies = await pool.query(
      `SELECT tablename, policyname FROM pg_policies
       WHERE schemaname = 'control_plane' AND tablename LIKE 'operator_recovery%' ORDER BY tablename`,
    );
    expect(policies.rows.map((r: { policyname: string }) => r.policyname).sort()).toEqual([
      'operator_recovery_attempts_own',
      'operator_recovery_audit_own',
      'operator_recovery_code_sets_own',
      'operator_recovery_codes_own',
    ]);

    const auditGrants = await pool.query(
      `SELECT privilege_type FROM information_schema.role_table_grants
       WHERE grantee = 'control_plane_app_role' AND table_schema = 'control_plane'
         AND table_name = 'operator_recovery_audit'`,
    );
    const privileges = auditGrants.rows.map((r: { privilege_type: string }) => r.privilege_type).sort();
    expect(privileges).toEqual(['INSERT', 'SELECT']);

    const indexes = await pool.query(
      `SELECT indexdef FROM pg_indexes WHERE schemaname = 'control_plane'
         AND indexname = 'operator_recovery_code_sets_active_sub_uq'`,
    );
    expect(indexes.rows).toHaveLength(1);
    expect(indexes.rows[0].indexdef).toContain('WHERE (revoked_at IS NULL)');

    const constraints = await pool.query(
      `SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint
       WHERE connamespace = 'control_plane'::regnamespace
         AND conrelid = 'control_plane.operator_recovery_codes'::regclass`,
    );
    const defs = constraints.rows.map((r: { def: string }) => r.def).join(' ');
    expect(defs).toContain('[0-9a-f]{64}');
    expect(defs).toContain('UNIQUE');
  });

  it('whenAppRoleWithForeignGuc_thenRlsHidesRowsAndRejectsForeignInsert', async () => {
    // Dono A cria set como superuser da conexão (fixture); papel da app com
    // GUC de outro sub enxerga 0 linhas e não insere para o dono alheio.
    await pool.query(
      'INSERT INTO control_plane.operator_recovery_code_sets (sub) VALUES ($1)',
      [sub],
    );
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE control_plane_app_role');
      await client.query("SELECT set_config('app.control_plane_sub', $1, true)", [otherSub]);
      const visible = await client.query(
        'SELECT count(*)::int AS n FROM control_plane.operator_recovery_code_sets WHERE sub = $1',
        [sub],
      );
      expect(visible.rows[0].n).toBe(0);
      await expect(
        client.query(
          'INSERT INTO control_plane.operator_recovery_code_sets (sub) VALUES ($1)',
          [sub],
        ),
      ).rejects.toThrow();
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }
    const mine = await pool.query(
      'SELECT count(*)::int AS n FROM control_plane.operator_recovery_code_sets WHERE sub = $1',
      [sub],
    );
    expect(mine.rows[0].n).toBe(1);
  });

  it('whenMigrationApplied_thenZeroRowsForFreshOwners', async () => {
    const sets = await pool.query(
      'SELECT count(*)::int AS n FROM control_plane.operator_recovery_code_sets WHERE sub = ANY($1)',
      [[sub, otherSub]],
    );
    // Só a linha da fixture do teste anterior existe; nada de backfill/dado.
    expect(sets.rows[0].n).toBeLessThanOrEqual(1);
    const codes = await pool.query(
      `SELECT count(*)::int AS n FROM control_plane.operator_recovery_codes c
       JOIN control_plane.operator_recovery_code_sets s ON s.id = c.set_id
       WHERE s.sub = ANY($1)`,
      [[sub, otherSub]],
    );
    expect(codes.rows[0].n).toBe(0);
  });
});
