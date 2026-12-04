import { existsSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request, { type Test } from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { Pool } from 'pg';
import { AppModule } from '../../src/app.module';
import { SESSION_STORE, createInMemorySessionStore } from '../../src/auth/session-store';
import { CLIENTE_DB } from '../../src/database/database.tokens';
import { loadB2Env } from '../support/b2-gate';
import { applyClienteMigration } from '../support/migrate';
import { applyCategoriesUsageSchema } from '../support/categories-schema';
import { namedDbFor } from '../support/c2-role';
import { configureEnv, createTestApp, signToken, type TestEnv } from '../support/setup';
import {
  CREATED_ID_PLACEHOLDER,
  FROZEN_BY_HUMANS,
  canCompareAfter,
  cleanupCategories,
  compareOutcomes,
  createCategoriesIdentity,
  ensureFreeCategory,
  expectsCreatedIdPlaceholder,
  isFrozenByHumans,
  normalizeCreatedId,
  normalizeTransport,
  readCategoriesFixture,
  seedCategories,
  type CategoriesFixture,
  type Divergence,
  type NormalizedOutcome,
} from './categories-golden-support';

/**
 * RF-06 — estação "depois". Cada caso capturado na fixture congelada
 * (`status: frozen`, aprovada por humano em 2026-12-04) é reexecutado ao vivo e
 * comparado por `status` + `body`; host/path/headers ficam FORA (normalização
 * decidida). Divergência é nomeada `caseId.field`.
 *
 * Superfície:
 * - GET/POST/PATCH/DELETE rodam contra a borda Nest (`CategoriesController`) com
 *   JWT cujo `sub` é o MESMO dono da captura (`placeholders.USER_A`).
 * - O caso `negacao cross-tenant` foi capturado em SQL/RLS, não numa rota; por
 *   isso é reexecutado na superfície "depois" equivalente (role
 *   `cliente_app_role` + `app.cliente_sub`), reproduzindo o mesmo envelope. O
 *   caminho HTTP cross-tenant é coberto por `categories-tenancy.spec.ts` e
 *   `categories-delete.spec.ts`.
 *
 * `excluir com uso` NÃO está em `casos`: está em `nao_capturados` (BLOCKED por
 * `enforce_tenant_quota`); não é inventado aqui e segue coberto por
 * `categories-delete.spec.ts`.
 */
const golden = readCategoriesFixture() as CategoriesFixture;
/** Ordem de captura importa: `listar próprio` roda antes de criar/atualizar. */
const CASE_IDS = Object.keys(golden.casos);

const UUID_PATTERN = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/**
 * Identidade de dados DESTE arquivo. Os UUIDs congelados da fixture
 * (`USER_A`, linhas, `FOREIGN_ID`, `FREE_ID`) são traduzidos para UUIDs
 * efêmeros; nenhuma linha é compartilhada com outro spec que rode em paralelo.
 */
const identity = createCategoriesIdentity(golden);
const USER_A = identity.userA;
const USER_B = identity.userB;
const FOREIGN_ID = identity.foreignId;
const FREE_ID = identity.freeId;

describe('RF-06 — golden "depois" ao vivo (borda Nest)', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;
  let tokenA: string;

  async function seed(): Promise<void> {
    await seedCategories(pool, identity);
  }

  function httpCall(caseId: string): Test {
    const definition = golden.casos[caseId];
    const server = app.getHttpServer();
    const casePath = identity.rewritePath(definition.request.path);
    let call: Test;
    switch (definition.request.method) {
      case 'GET':
        call = request(server).get(casePath);
        break;
      case 'POST':
        call = request(server).post(casePath);
        break;
      case 'PATCH':
        call = request(server).patch(casePath);
        break;
      case 'DELETE':
        call = request(server).delete(casePath);
        break;
      default:
        throw new Error(
          `método não reexecutável via HTTP: ${definition.request.method}`,
        );
    }
    if (definition.request.body !== undefined) {
      call = call.send(definition.request.body as Record<string, unknown>);
    }
    if (definition.request.token === 'owner') {
      call = call.set('Authorization', `Bearer ${tokenA}`);
    }
    return call;
  }

  /**
   * Caso SQL/RLS: reexecuta o MESMO probe (contagem + update/delete do
   * estrangeiro) na superfície "depois" — login superuser entra em
   * `cliente_app_role` (NOSUPERUSER/NOBYPASSRLS) e fixa `app.cliente_sub`, como
   * a captura fez com `SET LOCAL ROLE authenticated` + claim. Tudo em transação
   * revertida; nenhuma linha persiste.
   */
  async function captureCrossTenant(): Promise<NormalizedOutcome> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE cliente_app_role');
      await client.query("SELECT set_config('app.cliente_sub', $1, true)", [USER_A]);
      const denial = await client.query<{
        a_rows: number;
        b_rows: number;
        distinct_users: number;
      }>(
        `SELECT count(*)::int AS a_rows,
                count(*) FILTER (WHERE user_id = $1)::int AS b_rows,
                count(DISTINCT user_id)::int AS distinct_users
           FROM cliente.categories`,
        [USER_B],
      );
      const updated = await client.query(
        'UPDATE cliente.categories SET name = name WHERE id = $1 AND user_id = $2 RETURNING id',
        [FOREIGN_ID, USER_B],
      );
      const deleted = await client.query(
        'DELETE FROM cliente.categories WHERE id = $1 AND user_id = $2 RETURNING id',
        [FOREIGN_ID, USER_B],
      );
      const row = denial.rows[0];
      return {
        status: 200,
        body: {
          version: 'v1',
          data: {
            a_rows: row.a_rows,
            b_rows: row.b_rows,
            distinct_users: row.distinct_users,
            update_b: updated.rowCount,
            delete_b: deleted.rowCount,
          },
        },
      };
    } finally {
      try {
        await client.query('ROLLBACK');
      } catch {
        // estado desconhecido: a conexão só é liberada; nada persiste
      }
      client.release();
    }
  }

  async function capture(caseId: string): Promise<NormalizedOutcome> {
    const definition = golden.casos[caseId];
    if (definition.request.method === 'SQL') {
      return identity.toFrozenOutcome(await captureCrossTenant());
    }
    if (definition.request.method === 'DELETE') {
      await ensureFreeCategory(pool, identity);
    }
    const response = await httpCall(caseId);
    const normalized = normalizeTransport({
      host: 'http://127.0.0.1',
      path: definition.request.path,
      headers: response.headers as Record<string, string | string[] | undefined>,
      status: response.status,
      body: response.body,
    });
    const replayed = expectsCreatedIdPlaceholder(definition)
      ? normalizeCreatedId(normalized)
      : normalized;
    // Ids efêmeros desta execução voltam aos congelados antes da comparação.
    return identity.toFrozenOutcome(replayed);
  }

  beforeAll(async () => {
    env = configureEnv();
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
    pool = new Pool({ connectionString: b2.CLIENTE_DATABASE_URL });
    await applyClienteMigration(pool);
    await applyCategoriesUsageSchema(pool);
    app = await createTestApp(AppModule, CLIENTE_DB, namedDbFor(pool), [
      { token: SESSION_STORE, value: createInMemorySessionStore() },
    ]);
    tokenA = signToken(env, { sub: USER_A, role: 'admin' });
  });

  beforeEach(seed);

  afterAll(async () => {
    await app?.close();
    if (pool) {
      await cleanupCategories(pool, identity);
      await pool.end();
    }
  });

  it('whenFixtureFrozenByHuman_thenRf06MayBeDeclaredComplete', () => {
    expect(readCategoriesFixture()).not.toBeNull();
    expect(golden.status).toBe(FROZEN_BY_HUMANS);
    expect(golden.aprovacao.aprovado_por).toBe('humano');
    expect(golden.aprovacao.data).toBe('2026-12-04');
    expect(golden.aprovacao.artefato).toBe(
      'backend/apps/cliente/test/golden/categories-before.fixture.json',
    );
    expect(isFrozenByHumans(golden), 'aprovação humana congela a fixture').toBe(true);
    expect(canCompareAfter(golden)).toBe(true);
  });

  it('whenAfterCaptured_thenMatchesBeforeForEveryCase', async () => {
    const divergences: Divergence[] = [];
    for (const caseId of CASE_IDS) {
      const normalized = await capture(caseId);
      expect(typeof normalized.status, `${caseId}: status depois`).toBe('number');
      divergences.push(...compareOutcomes(caseId, golden.casos[caseId].antes, normalized));
    }
    expect(
      divergences,
      `divergências antes/depois: ${divergences
        .map((item) => `${item.caseId}.${item.field}`)
        .join(', ')}`,
    ).toEqual([]);
  });

  it('whenCreateCaptured_then201WithRealUuidNormalizedToPlaceholder', async () => {
    const response = await httpCall('criar válido');

    expect(response.status).toBe(201);
    const created = (response.body as { data: { id: string } }).data;
    expect(created.id).toMatch(UUID_PATTERN);
    expect(created.id).not.toBe(CREATED_ID_PLACEHOLDER);

    const normalized = normalizeCreatedId(
      normalizeTransport({
        host: 'http://127.0.0.1',
        path: golden.casos['criar válido'].request.path,
        headers: response.headers as Record<string, string | string[] | undefined>,
        status: response.status,
        body: response.body,
      }),
    );
    expect(normalized.body).toEqual(golden.casos['criar válido'].antes.body);
  });

  it('whenForeignUpdateCaptured_then404WithoutPiiAndRowUntouched', async () => {
    const normalized = await capture('atualizar estrangeiro');

    expect(normalized).toEqual(golden.casos['atualizar estrangeiro'].antes);
    const serialized = JSON.stringify(normalized.body);
    expect(serialized).toContain('category-not-found');
    expect(serialized).not.toContain(FOREIGN_ID);
    expect(serialized).not.toContain(USER_B);

    const stored = await pool.query('SELECT name FROM cliente.categories WHERE id = $1', [
      FOREIGN_ID,
    ]);
    expect(stored.rowCount).toBe(1);
    expect(stored.rows[0].name).toBe('Do B');
  });

  it('whenDeleteFreeCaptured_then204EmptyAndRowIsGone', async () => {
    const normalized = await capture('excluir sem uso');

    expect(normalized).toEqual(golden.casos['excluir sem uso'].antes);
    expect(normalized.status).toBe(204);
    expect(normalized.body).toEqual({});
    const stored = await pool.query('SELECT 1 FROM cliente.categories WHERE id = $1', [
      FREE_ID,
    ]);
    expect(stored.rowCount).toBe(0);
  });

  it('whenDeleteWithUsageIsNotCaptured_thenBlockedIsDocumentedAndCoveredByDeleteSpec', () => {
    // O caso NÃO foi forjado: continua fora de `casos`, declarado BLOCKED.
    expect(golden.casos['excluir com uso']).toBeUndefined();
    const blocked = golden.nao_capturados?.['excluir com uso'] ?? '';
    expect(blocked).toContain('BLOCKED');
    expect(blocked).toContain('categories-delete.spec.ts');
    expect(
      existsSync(path.resolve(process.cwd(), 'apps/cliente/test/categories-delete.spec.ts')),
      'cobertura do BLOCKED na borda (409 com contagem) existe',
    ).toBe(true);
  });

  it('whenNormalized_thenOnlyStatusAndBodyRemain', async () => {
    const normalized = await capture('listar próprio');
    expect(Object.keys(normalized).sort()).toEqual(['body', 'status']);
  });

  it('whenSyntheticFrozenWithoutHuman_thenStillRefused', () => {
    const synthetic: CategoriesFixture = {
      ...golden,
      status: FROZEN_BY_HUMANS,
      aprovacao: { aprovado_por: null, data: null, artefato: null },
    };
    expect(isFrozenByHumans(synthetic)).toBe(false);
    expect(canCompareAfter(synthetic)).toBe(false);
  });

  it('whenCompareFindsDrift_thenNamesCaseIdField', () => {
    const before: NormalizedOutcome = { status: 200, body: { version: 'v1', data: [] } };
    const statusDiff = compareOutcomes('listar próprio', before, {
      status: 500,
      body: before.body,
    });
    expect(statusDiff.map((item) => `${item.caseId}.${item.field}`)).toEqual([
      'listar próprio.status',
    ]);

    const bodyDiff = compareOutcomes('listar próprio', before, {
      status: 200,
      body: { version: 'v1', data: [{ extra: true }] },
    });
    expect(bodyDiff.map((item) => `${item.caseId}.${item.field}`)).toEqual([
      'listar próprio.body',
    ]);

    expect(compareOutcomes('listar próprio', before, before)).toEqual([]);
  });
});
