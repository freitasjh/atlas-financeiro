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
 * Transição dos invariantes da fatia de leitura (SPEC §7.2). As asserções
 * "nenhum verbo/statement de escrita" e "role não escreve" foram SUPERADAS pela
 * escrita atômica e têm sucessoras nomeadas:
 * - verbos só no controller de escrita e 401 sem token → `transactions-write-contract.spec.ts`;
 * - statements só no service de escrita com predicado de dono → `transactions-write-guards.spec.ts`;
 * - grants intencionais + cross-owner negado → `transactions-write-migration.spec.ts`/`transactions-c2.spec.ts`.
 * A asserção de arquivo da `004` (1 GRANT SELECT) permanece.
 */
const ROOT = path.resolve(process.cwd());
const SRC = path.join(ROOT, 'apps/cliente/src/transactions');
const MIGRATION = path.join(ROOT, 'migrations/004_cliente_transactions.sql');
const RELATIVE_SRC = path.relative(ROOT, SRC).split(path.sep).join('/');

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

describe('transição dos guardas de leitura (004 preservada)', () => {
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

  it('whenModuleIsScanned_thenWriteVerbsLiveOnlyInTheWriteController', () => {
    for (const file of sourceFiles(SRC)) {
      const source = stripComments(readFileSync(file, 'utf8'));
      const relative = path.relative(ROOT, file).split(path.sep).join('/');
      const verbs = source.match(/@(Post|Patch|Delete)\(/g) ?? [];
      if (relative === `${RELATIVE_SRC}/transactions.controller.ts`) {
        // Leitura (`GET`/`GET usage`) + escrita (`POST`, `PATCH` ×2, `DELETE`)
        // + transferência (`POST transfer`) — nenhuma outra rota de escrita.
        expect(verbs.sort()).toEqual(['@Delete(', '@Patch(', '@Patch(', '@Post(', '@Post(']);
      } else {
        expect(verbs, `${relative} não pode declarar rota`).toEqual([]);
      }
    }
  });

  it('whenReadOnlyModuleFilesAreScanned_thenNoWriteTokenAppears', () => {
    // Borda de escrita = controller (verbos HTTP) + service (builders). Nos
    // demais arquivos do módulo o token não pode existir de forma alguma; a
    // sucessora `transactions-write-guards.spec.ts` prova o predicado de dono.
    const WRITE_FILES = new Set([
      `${RELATIVE_SRC}/transactions.controller.ts`,
      `${RELATIVE_SRC}/transactions.service.ts`,
    ]);
    for (const file of sourceFiles(SRC)) {
      const relative = path.relative(ROOT, file).split(path.sep).join('/');
      if (WRITE_FILES.has(relative)) continue;
      const source = stripComments(readFileSync(file, 'utf8'));
      expect(source, relative).not.toMatch(/\b(?:INSERT|UPDATE|DELETE|TRUNCATE)\b/i);
    }
  });

  it('whenAnyModuleFileIsScanned_thenNoRawWriteSqlStatementExists', () => {
    // O service usa builders tipados do Drizzle (`.insert/.update/.delete`);
    // SQL bruto de escrita não pode existir em nenhum arquivo do módulo.
    for (const file of sourceFiles(SRC)) {
      const relative = path.relative(ROOT, file).split(path.sep).join('/');
      const source = stripComments(readFileSync(file, 'utf8'));
      expect(source, relative).not.toMatch(
        /\b(?:INSERT\s+INTO|UPDATE\s+(?:ONLY\s+)?[^\s]+\s+SET|DELETE\s+FROM|MERGE\s+INTO|COPY\s+[^\s]+\s+FROM|TRUNCATE)\b/i,
      );
    }
  });

  it('whenWriteBuildersAreScanned_thenTheyLiveOnlyInTheWriteService', () => {
    const hits = sourceFiles(SRC)
      .filter((file) =>
        /\.(?:insert|update|delete)\((?:transactions|accounts|categories)\)/.test(
          stripComments(readFileSync(file, 'utf8')),
        ),
      )
      .map((file) => path.relative(ROOT, file).split(path.sep).join('/'));
    expect(hits).toEqual([`${RELATIVE_SRC}/transactions.service.ts`]);
  });

  it('whenMigration004IsRead_thenItStillGrantsOnlySelect', () => {
    const sql = readFileSync(MIGRATION, 'utf8');
    const grants = sql.match(/^\s*GRANT\b.*$/gim) ?? [];
    expect(grants).toHaveLength(1);
    expect(grants[0]).toContain('SELECT');
    expect(sql).not.toMatch(/GRANT\s+(?:ALL|INSERT|UPDATE|DELETE)/i);
  });

  it('whenWriteMigrationIsApplied_thenWriteIsIntentionalAndBoundToTheSubject', async () => {
    // Sucessora nomeada: os grants de escrita vêm da 005 (não da 004).
    const privileges = await pool.query<{
      can_select: boolean;
      can_insert: boolean;
    }>(
      `SELECT has_table_privilege('cliente_app_role', 'cliente.transactions', 'SELECT') AS can_select,
              has_table_privilege('cliente_app_role', 'cliente.transactions', 'INSERT') AS can_insert`,
    );
    expect(privileges.rows[0]).toEqual({ can_select: true, can_insert: true });
  });

  it('whenWriteRoutesAreCalledWithoutToken_then401InsteadOf404', async () => {
    const id = '9a7b1f2c-3d8e-4f6a-9b2c-1d3e5f7a9b0c';
    for (const method of ['post', 'patch', 'delete'] as const) {
      const path = method === 'post' ? '/transactions' : `/transactions/${id}`;
      const response = await request(app.getHttpServer())
        [method](path)
        .send({ amountCents: 1 });
      expect(response.status, method).toBe(401);
    }
    // PUT não pertence ao contrato da fatia.
    await request(app.getHttpServer()).put('/transactions').send({ amountCents: 1 }).expect(404);

    // Token válido passa pelo guard e falha na resolução do dono/recurso (404).
    const token = signToken(env, { sub: id, role: 'admin' });
    const guarded = await request(app.getHttpServer())
      .delete(`/transactions/${id}`)
      .set('Authorization', `Bearer ${token}`);
    expect(guarded.status).toBe(404);
  });
});
