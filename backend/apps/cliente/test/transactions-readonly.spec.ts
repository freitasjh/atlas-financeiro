import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { Pool } from 'pg';
import { AppModule } from '../src/app.module';
import { SESSION_STORE, createInMemorySessionStore } from '../src/auth/session-store';
import { CLIENTE_DB } from '../src/database/database.tokens';
import { loadB2Env } from './support/b2-gate';
import { applyClienteMigration } from './support/migrate';
import { namedDbFor } from './support/c2-role';
import { configureEnv, createTestApp, signToken, type TestEnv } from './support/setup';

/**
 * RF-05 — zero escrita: nenhuma rota de escrita no módulo, nenhum statement
 * INSERT/UPDATE/DELETE no código Nest, nenhum grant de escrita na tabela.
 */
const ROOT = path.resolve(process.cwd());
const SRC = path.join(ROOT, 'apps/cliente/src/transactions');
const MIGRATION = path.join(ROOT, 'migrations/004_cliente_transactions.sql');

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(full));
    else if (entry.name.endsWith('.ts')) out.push(full);
  }
  return out;
}

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:])\/\/.*$/gm, '$1 ');
}

describe('RF-05 — zero escrita (rota, SQL e grant)', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;

  beforeAll(async () => {
    env = configureEnv();
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
    pool = new Pool({ connectionString: b2.CLIENTE_DATABASE_URL });
    await applyClienteMigration(pool);
    app = await createTestApp(AppModule, CLIENTE_DB, namedDbFor(pool), [
      { token: SESSION_STORE, value: createInMemorySessionStore() },
    ]);
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('whenModuleIsScanned_thenNoWriteVerbExists', () => {
    const files = sourceFiles(SRC);
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const source = stripComments(readFileSync(file, 'utf8'));
      expect(source, path.relative(ROOT, file)).not.toMatch(/@(Post|Patch|Put|Delete)\(/);
    }
  });

  it('whenModuleSqlIsScanned_thenNoWriteStatementAppearsAtAll', () => {
    const hits = sourceFiles(SRC).flatMap((file) => {
      const source = stripComments(readFileSync(file, 'utf8'));
      const match = /\b(?:INSERT|UPDATE|DELETE)\b/i.exec(source);
      return match ? [`${path.relative(ROOT, file)}:${match[0]}`] : [];
    });
    expect(hits).toEqual([]);
  });

  it('whenMigrationGrantsAreRead_thenOnlySelectIsGranted', () => {
    const sql = readFileSync(MIGRATION, 'utf8');
    const grants = sql.match(/^\s*GRANT\b.*$/gim) ?? [];
    expect(grants).toHaveLength(1);
    expect(grants[0]).toContain('SELECT');
    expect(sql).not.toMatch(/GRANT\s+(?:ALL|INSERT|UPDATE|DELETE)/i);
  });

  it('whenTablePrivilegesAreChecked_thenRuntimeRoleCannotWrite', async () => {
    const result = await pool.query<{
      can_insert: boolean;
      can_update: boolean;
      can_delete: boolean;
    }>(
      `SELECT has_table_privilege('cliente_app_role', 'cliente.transactions', 'INSERT') AS can_insert,
              has_table_privilege('cliente_app_role', 'cliente.transactions', 'UPDATE') AS can_update,
              has_table_privilege('cliente_app_role', 'cliente.transactions', 'DELETE') AS can_delete`,
    );
    expect(result.rows[0]).toEqual({
      can_insert: false,
      can_update: false,
      can_delete: false,
    });
  });

  it('whenWriteMethodsAreCalled_thenRouterAnswers404', async () => {
    const token = signToken(env, { sub: '9a7b1f2c-3d8e-4f6a-9b2c-1d3e5f7a9b0c', role: 'admin' });
    for (const method of ['post', 'patch', 'put', 'delete'] as const) {
      const response = await request(app.getHttpServer())
        [method]('/transactions')
        .set('Authorization', `Bearer ${token}`)
        .send({ amountCents: 1 });
      expect(response.status, method).toBe(404);
    }
  });
});
