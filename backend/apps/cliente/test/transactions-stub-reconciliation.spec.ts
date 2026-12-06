import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { loadB2Env } from './support/b2-gate';
import {
  applyClienteMigration,
  applyClienteSql,
  stripOuterTransaction,
} from './support/migrate';

/**
 * RF-07 (P7) — a DDL real é a única fonte de schema: nenhuma cópia estática de
 * DDL da tabela fora da `004`; o stub de 3 colunas faz a asserção falhar alto
 * em vez de mascarar.
 */
const ROOT = path.resolve(process.cwd());
const MIGRATION_004 = path.join(ROOT, 'migrations/004_cliente_transactions.sql');

function sqlAndTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sqlAndTsFiles(full));
    else if (/\.(sql|ts)$/.test(entry.name)) out.push(full);
  }
  return out;
}

describe('RF-07 — reconciliação do stub de 3 colunas', () => {
  let pool: Pool;
  let admin: Pool;
  let isolated: Pool | null = null;
  let dbName = '';

  beforeAll(async () => {
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
    pool = new Pool({ connectionString: b2.CLIENTE_DATABASE_URL });
    await applyClienteMigration(pool);
    admin = new Pool({ connectionString: b2.CLIENTE_DATABASE_URL });
  });

  /** `57P01` só é esperado no teardown; qualquer outra falha continua explícita. */
  function tolerateExpectedTermination(target: Pool): void {
    target.on('error', (error: Error & { code?: string }) => {
      if (error?.code !== '57P01') throw error;
    });
  }

  afterAll(async () => {
    // Fecha o pool do stub ANTES de encerrar backends: sem cliente órfão no teardown.
    if (isolated) {
      try {
        await isolated.end();
      } catch (error) {
        if ((error as { code?: string }).code !== '57P01') throw error;
      }
      isolated = null;
    }
    if (admin && dbName) {
      // Terminação dirigida apenas às conexões do db efêmero; sem retry cego.
      await admin.query(
        `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
          WHERE datname = $1 AND pid <> pg_backend_pid()`,
        [dbName],
      );
      await admin.query(`DROP DATABASE IF EXISTS "${dbName}"`).catch((error) => {
        if ((error as { code?: string }).code !== '3D000') throw error;
      });
      dbName = '';
    }
    await admin?.end();
    await pool?.end();
  });

  it('whenRepositoryIsScanned_thenCreateTableLivesOnlyInMigration004', () => {
    const SELF = __filename;
    const hits = sqlAndTsFiles(path.join(ROOT, 'apps'))
      .concat(sqlAndTsFiles(path.join(ROOT, 'migrations')))
      .filter((file) => file !== MIGRATION_004 && file !== SELF)
      .filter((file) => /CREATE\s+TABLE[^;]*cliente\.transactions/i.test(readFileSync(file, 'utf8')))
      .map((file) => path.relative(ROOT, file));
    expect(hits).toEqual([]);
  });

  it('whenEffectiveSchemaIsRead_thenItMatchesTheContract', async () => {
    const columns = await pool.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
        WHERE table_schema = 'cliente' AND table_name = 'transactions'
        ORDER BY column_name`,
    );
    // 004 (12) + 007 (split_group_id) + 008 (invoice_id, installment_number)
    // + 009 (fitid, dedup_hash).
    expect(columns.rows).toHaveLength(17);
    expect(columns.rows.map((row) => row.column_name)).toContain('dedup_hash');
    expect(columns.rows.map((row) => row.column_name)).toContain('fitid');
    expect(columns.rows.map((row) => row.column_name)).toContain('installment_plan_id');
    expect(columns.rows.map((row) => row.column_name)).toContain('split_group_id');
    expect(columns.rows.map((row) => row.column_name)).toContain('invoice_id');
    expect(columns.rows.map((row) => row.column_name)).toContain('installment_number');
    expect(columns.rows.map((row) => row.column_name)).not.toContain('tenant_id');
  });

  it('whenThreeColumnStubPrecedesTheMigration_thenAssertionFailsHigh', async () => {
    const b2 = loadB2Env();
    const base = b2.CLIENTE_DATABASE_URL as string;
    const url = new URL(base);
    dbName = `cliente_stub_${randomUUID().replace(/-/g, '')}`;
    await admin.query(`CREATE DATABASE "${dbName}"`);
    url.pathname = `/${dbName}`;
    isolated = new Pool({ connectionString: url.toString() });
    tolerateExpectedTermination(isolated);
    await isolated.query(`
      CREATE SCHEMA IF NOT EXISTS cliente;
      CREATE TABLE ${'cliente'}.${'transactions'} (
        id uuid PRIMARY KEY,
        user_id uuid NOT NULL,
        category_id uuid,
        date date NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      );
    `);
    const raw = stripOuterTransaction(readFileSync(MIGRATION_004, 'utf8'));

    await expect(applyClienteSql(isolated, raw)).rejects.toThrow(/schema divergente/);
  });
});
