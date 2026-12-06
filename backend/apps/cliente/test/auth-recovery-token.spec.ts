import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { loadB2Env } from './support/b2-gate';
import { applyAuthFlowsMigration, cleanupAuthFlows } from './support/auth-flows-fixture';

const PREFIX = `authtoken-${randomUUID().slice(0, 8)}`;

describe('auth-flows — DDL aditiva 011 e token opaco (RF-04/NFR-01)', () => {
  let pool: Pool;

  beforeAll(async () => {
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
    pool = new Pool({ connectionString: b2.CLIENTE_DATABASE_URL });
    await applyAuthFlowsMigration(pool);
    await applyAuthFlowsMigration(pool); // idempotente
  });

  afterAll(async () => {
    await cleanupAuthFlows(pool, PREFIX);
    await pool.end();
  });

  it('whenMigrationApplied_thenTablesStatesIndexAndTtl15Exist', async () => {
    const tables = await pool.query(
      `SELECT to_regclass('cliente.auth_password_intents') AS intents,
              to_regclass('cliente.auth_recovery_tokens') AS tokens`,
    );
    expect(tables.rows[0].intents).not.toBeNull();
    expect(tables.rows[0].tokens).not.toBeNull();

    const columns = await pool.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'cliente' AND table_name = 'auth_recovery_tokens'`,
    );
    expect(columns.rows.map((row: { column_name: string }) => row.column_name)).toEqual(
      expect.arrayContaining(['token_hash', 'intent_id', 'estado', 'expira_em', 'consumido_em']),
    );

    const checks = await pool.query(
      `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
       WHERE conrelid = 'cliente.auth_recovery_tokens'::regclass AND contype = 'c'`,
    );
    const defs = checks.rows.map((row: { def: string }) => row.def).join(' ');
    expect(defs).toMatch(/15 minutes|00:15:00/);
    expect(defs).toMatch(/ativo|usado|revogado/);

    const unique = await pool.query(
      `SELECT contype FROM pg_constraint
       WHERE conrelid = 'cliente.auth_recovery_tokens'::regclass
         AND contype = 'p' AND conkey = (SELECT ARRAY[
           (SELECT attnum FROM pg_attribute WHERE attrelid = 'cliente.auth_recovery_tokens'::regclass AND attname = 'token_hash' AND NOT attisdropped)
         ]::smallint[])`,
    );
    expect(unique.rowCount).toBe(1);

    const index = await pool.query(
      `SELECT indexdef FROM pg_indexes
       WHERE schemaname = 'cliente' AND tablename = 'auth_password_intents'`,
    );
    expect(index.rows.map((row: { indexdef: string }) => row.indexdef).join(' ')).toMatch(
      /\(sub, estado, expira_em\)/,
    );
  });

  it('whenRlsInspected_thenBothTablesAreForcedByOwnerSub', async () => {
    const tables = await pool.query(
      `SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class
       WHERE oid IN ('cliente.auth_password_intents'::regclass, 'cliente.auth_recovery_tokens'::regclass)`,
    );
    expect(tables.rows).toHaveLength(2);
    expect(tables.rows.every((row: { relrowsecurity: boolean; relforcerowsecurity: boolean }) =>
      row.relrowsecurity && row.relforcerowsecurity)).toBe(true);

    const policies = await pool.query(
      `SELECT tablename, policyname FROM pg_policies
       WHERE schemaname = 'cliente'
         AND tablename IN ('auth_password_intents', 'auth_recovery_tokens')`,
    );
    expect(policies.rows.map((row: { tablename: string }) => row.tablename).sort()).toEqual([
      'auth_password_intents',
      'auth_recovery_tokens',
    ]);
  });

  it('whenHashResolverInspected_thenNarrowSecurityDefinerOnly', async () => {
    const result = await pool.query(
      `SELECT prosecdef, proconfig::text AS proconfig, proacl::text AS proacl,
              prosrc, prorettype::regtype::text AS retorno
       FROM pg_proc WHERE oid = 'cliente.sub_por_hash_recovery(text)'::regprocedure`,
    );
    expect(result.rows).toHaveLength(1);
    const fn = result.rows[0] as {
      prosecdef: boolean;
      proconfig: string;
      proacl: string;
      prosrc: string;
      retorno: string;
    };
    expect(fn.prosecdef).toBe(true);
    expect(fn.retorno).toBe('text');
    expect(fn.proconfig).toContain('search_path=cliente, pg_temp');
    expect(fn.proacl).toContain('cliente_app_role=X');
    expect(fn.proacl).not.toMatch(/(^|\{|,)=X/);
    expect(fn.prosrc).toContain('auth_recovery_tokens');
    expect(fn.prosrc).not.toContain('credenciais');
  });

  it('whenClosedMigrationsRead_thenNoFlowTablesInjected', () => {
    const dir = path.resolve(process.cwd(), 'migrations');
    const closed = readdirSync(dir).filter((name) => /^0(0[1-9]|10)_.*\.sql$/.test(name));
    expect(closed.length).toBe(10);
    for (const name of closed) {
      const sql = readFileSync(path.join(dir, name), 'utf8');
      expect(sql, name).not.toContain('auth_password_intents');
      expect(sql, name).not.toContain('auth_recovery_tokens');
    }
  });
});
