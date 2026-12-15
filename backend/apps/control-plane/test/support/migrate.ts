import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Pool, PoolClient } from 'pg';

const MIGRATION = path.resolve(process.cwd(), 'migrations/012_control_plane_auth.sql');
const RECOVERY_MIGRATION = path.resolve(
  process.cwd(),
  'migrations/015_control_plane_recovery_codes.sql',
);
export const RECOVERY_MIGRATION_NAME = '015_control_plane_recovery_codes.sql';

export const CONTROL_PLANE_MIGRATION_LOCK_KEY = 881234568;
export const CONTROL_PLANE_MIGRATION_NAME = '012_control_plane_auth.sql';
export const TEST_MIGRATIONS_TABLE = 'control_plane.__test_migrations';

export function hashSql(sql: string): string {
  return createHash('sha256').update(sql).digest('hex');
}

/** Espelha `stripOuterTransaction` de apps/cliente/test/support/migrate.ts. */
export function stripOuterTransaction(sql: string): string {
  return sql
    .replace(/\r\n?/g, '\n')
    .replace(/^[ \t]*BEGIN[ \t]*;[ \t]*(?:--[^\n]*)?$/gim, '')
    .replace(/^[ \t]*COMMIT[ \t]*;[ \t]*(?:--[^\n]*)?$/gim, '');
}

export function controlPlaneMigrationSql(): string {
  return stripOuterTransaction(readFileSync(MIGRATION, 'utf8'));
}

async function withLock<T>(pool: Pool, work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [CONTROL_PLANE_MIGRATION_LOCK_KEY]);
    return await work(client);
  } finally {
    try {
      await client.query('SELECT pg_advisory_unlock($1)', [CONTROL_PLANE_MIGRATION_LOCK_KEY]);
    } finally {
      client.release();
    }
  }
}

/**
 * Aplica a 012 no banco do control-plane, uma única vez por hash (guard
 * `control_plane.__test_migrations`). DDL de catálogo (schema/role) é
 * serializada pelo advisory lock.
 */
export async function applyControlPlaneMigration(pool: Pool): Promise<void> {
  const sql = controlPlaneMigrationSql();
  const hash = hashSql(sql);
  await withLock(pool, async (client) => {
    await client.query(`
      CREATE SCHEMA IF NOT EXISTS control_plane;
      CREATE TABLE IF NOT EXISTS ${TEST_MIGRATIONS_TABLE} (
        name text PRIMARY KEY,
        hash text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      );
    `);
    const recorded = await client.query<{ hash: string }>(
      `SELECT hash FROM ${TEST_MIGRATIONS_TABLE} WHERE name = $1`,
      [CONTROL_PLANE_MIGRATION_NAME],
    );
    if (recorded.rows[0]?.hash === hash) return;
    await client.query('BEGIN');
    try {
      await client.query(sql);
      await client.query(
        `INSERT INTO ${TEST_MIGRATIONS_TABLE} (name, hash, applied_at)
         VALUES ($1, $2, now())
         ON CONFLICT (name) DO UPDATE SET hash = EXCLUDED.hash, applied_at = now()`,
        [CONTROL_PLANE_MIGRATION_NAME, hash],
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
  });
}

export function recoveryMigrationSql(): string {
  return stripOuterTransaction(readFileSync(RECOVERY_MIGRATION, 'utf8'));
}

/** Aplica a 015 uma única vez por hash, sob o mesmo advisory lock da 012. */
export async function applyRecoveryCodesMigration(pool: Pool): Promise<void> {
  const sql = recoveryMigrationSql();
  const hash = hashSql(sql);
  await withLock(pool, async (client) => {
    await client.query(`
      CREATE SCHEMA IF NOT EXISTS control_plane;
      CREATE TABLE IF NOT EXISTS ${TEST_MIGRATIONS_TABLE} (
        name text PRIMARY KEY,
        hash text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      );
    `);
    const recorded = await client.query<{ hash: string }>(
      `SELECT hash FROM ${TEST_MIGRATIONS_TABLE} WHERE name = $1`,
      [RECOVERY_MIGRATION_NAME],
    );
    if (recorded.rows[0]?.hash === hash) return;
    await client.query('BEGIN');
    try {
      await client.query(sql);
      await client.query(
        `INSERT INTO ${TEST_MIGRATIONS_TABLE} (name, hash, applied_at)
         VALUES ($1, $2, now())
         ON CONFLICT (name) DO UPDATE SET hash = EXCLUDED.hash, applied_at = now()`,
        [RECOVERY_MIGRATION_NAME, hash],
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
  });
}

/**
 * bcrypt transitório (D-02) usa `crypt()` do pgcrypto no banco do control-plane.
 * É preparo de ambiente de staging/teste, não parte da 012.
 * Retorna false quando a extensão não pode ser criada (teste skipa com motivo).
 */
export async function ensurePgcrypto(pool: Pool): Promise<boolean> {
  try {
    await pool.query('CREATE EXTENSION IF NOT EXISTS pgcrypto');
    return true;
  } catch {
    return false;
  }
}
