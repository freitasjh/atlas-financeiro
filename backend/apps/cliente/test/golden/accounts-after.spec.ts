import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { AppModule } from '../../src/app.module';
import { SESSION_STORE, createInMemorySessionStore } from '../../src/auth/session-store';
import { CLIENTE_DB, type NamedDatabase } from '../../src/database/database.tokens';
import { loadB2Env } from '../support/b2-gate';
import { applyClienteMigration } from '../support/migrate';
import { applyAccountsSchema } from '../support/accounts-schema';
import { configureEnv, createTestApp, signToken, type TestEnv } from '../support/setup';
import {
  FROZEN_BY_HUMANS,
  compareOutcomes,
  freshPlaceholderData,
  isFrozenByHumans,
  normalizeTransport,
  readAccountsFixture,
  resolvePlaceholders,
  type AccountsFixture,
  type Divergence,
} from './accounts-golden-support';

/**
 * RF-05 — estação "depois". Compara `POST /accounts/set-default` caso a caso
 * contra o golden "antes" (fixture `frozen`, aprovada por humano em 2026-12-03).
 *
 * Normalização decidida: host/path + status/corpo. Headers ficam FORA do
 * conjunto; a comparação é `status` e `body`, com divergência nomeada
 * `caseId.field`. Sucesso = 204 sem corpo; 401 sem token; 404 `account-not-found`
 * sem id/PII. Banco: Postgres real (o mesmo usado por `accounts-edge.spec.ts`).
 */
const golden = readAccountsFixture() as AccountsFixture;
const data = freshPlaceholderData(golden);
const CASE_IDS = Object.keys(golden.casos).sort();

const USER_A = data.USER_A;
const A_DEFAULT = data.A_DEFAULT;
const A_SECOND = data.A_SECOND;
const FOREIGN_USER = data.FOREIGN_USER;
const FOREIGN_ACCOUNT = data.FOREIGN_ACCOUNT;

describe('golden "depois" — POST /accounts/set-default (RF-05)', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;
  let tokenA: string;

  async function defaultsOf(userId: string): Promise<string[]> {
    const result = await pool.query<{ id: string }>(
      'SELECT id FROM cliente.accounts WHERE user_id = $1 AND is_default ORDER BY id',
      [userId],
    );
    return result.rows.map((row) => row.id);
  }

  async function resetDefaults(): Promise<void> {
    await pool.query(
      'UPDATE cliente.accounts SET is_default = false WHERE user_id = ANY($1::uuid[])',
      [[USER_A, FOREIGN_USER]],
    );
    await pool.query(
      'UPDATE cliente.accounts SET is_default = true WHERE id = ANY($1::uuid[])',
      [[A_DEFAULT, FOREIGN_ACCOUNT]],
    );
  }

  function callFor(caseId: string) {
    const definition = golden.casos[caseId];
    const body = {
      accountId: resolvePlaceholders(definition.request.body.accountId, data),
    };
    const call = request(app.getHttpServer())
      .post(definition.request.path)
      .send(body);
    return definition.request.token === 'owner'
      ? call.set('Authorization', `Bearer ${tokenA}`)
      : call;
  }

  async function capture(caseId: string) {
    const response = await callFor(caseId);
    // Transporte cru (com host/path/headers) entra na normalização; só status/body saem.
    return {
      response,
      normalized: normalizeTransport({
        host: 'http://127.0.0.1',
        path: golden.casos[caseId].request.path,
        headers: response.headers as Record<string, string | string[] | undefined>,
        status: response.status,
        body: response.body,
      }),
    };
  }

  beforeAll(async () => {
    env = configureEnv();
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();

    pool = new Pool({ connectionString: b2.CLIENTE_DATABASE_URL });
    await applyClienteMigration(pool);
    await applyAccountsSchema(pool);
    // Teardown de fixture: só as linhas dos usuários efêmeros deste arquivo.
    await pool.query(
      'DELETE FROM cliente.accounts WHERE user_id = ANY($1::uuid[])',
      [[USER_A, FOREIGN_USER]],
    );
    await pool.query(
      `INSERT INTO cliente.accounts (id, user_id, is_default) VALUES
        ($1, $2, true), ($3, $2, false), ($4, $5, true)`,
      [A_DEFAULT, USER_A, A_SECOND, FOREIGN_ACCOUNT, FOREIGN_USER],
    );

    const named = {
      token: CLIENTE_DB,
      schema: 'cliente',
      role: 'cliente_app_role',
      url: '',
      pool,
      db: drizzle(pool),
      probe: vi.fn(async () => true),
    } as unknown as NamedDatabase;

    app = await createTestApp(AppModule, CLIENTE_DB, named, [
      { token: SESSION_STORE, value: createInMemorySessionStore() },
    ]);
    tokenA = signToken(env, { sub: USER_A, role: 'admin' });
  });

  beforeEach(async () => {
    await resetDefaults();
  });

  afterAll(async () => {
    await app?.close();
    if (pool) {
      await pool.query(
        'DELETE FROM cliente.accounts WHERE user_id = ANY($1::uuid[])',
        [[USER_A, FOREIGN_USER]],
      );
      await pool.end();
    }
  });

  it('whenAfterCaptured_thenMatchesBeforeForEveryCase', async () => {
    const divergences: Divergence[] = [];
    for (const id of CASE_IDS) {
      const { response, normalized } = await capture(id);
      expect(typeof response.status, `${id}: status depois`).toBe('number');
      divergences.push(...compareOutcomes(id, golden.casos[id].antes, normalized));
    }
    expect(
      divergences,
      `divergências antes/depois: ${divergences.map((d) => `${d.caseId}.${d.field}`).join(', ')}`,
    ).toEqual([]);
  });

  it('whenSuccessCaptured_then204HasNoBodyAndPromotesOwnedAccount', async () => {
    const { response } = await capture('sucesso');

    expect(response.status).toBe(204);
    expect(response.text).toBe('');
    expect(response.body).toEqual({});
    expect(await defaultsOf(USER_A)).toEqual([A_SECOND]);
    expect(await defaultsOf(FOREIGN_USER)).toEqual([FOREIGN_ACCOUNT]);
  });

  it('whenNoToken_then401AndDoesNotMutate', async () => {
    const { normalized } = await capture('sem token');

    expect(normalized.status).toBe(401);
    expect(JSON.stringify(normalized.body)).toContain('Unauthorized');
    expect(await defaultsOf(USER_A)).toEqual([A_DEFAULT]);
    expect(await defaultsOf(FOREIGN_USER)).toEqual([FOREIGN_ACCOUNT]);
  });

  it('whenAccountBelongsToAnotherUser_then404AccountNotFoundWithoutPiiAndNoMutation', async () => {
    const { normalized } = await capture('conta estrangeira');

    expect(normalized.status).toBe(404);
    const serialized = JSON.stringify(normalized.body);
    expect(serialized).toContain('account-not-found');
    expect(serialized).not.toContain(FOREIGN_ACCOUNT);
    expect(serialized).not.toContain(FOREIGN_USER);
    expect(await defaultsOf(USER_A)).toEqual([A_DEFAULT]);
    expect(await defaultsOf(FOREIGN_USER)).toEqual([FOREIGN_ACCOUNT]);
  });

  it('whenNormalized_thenOnlyStatusAndBodyRemain', async () => {
    const { normalized } = await capture('sucesso');
    expect(Object.keys(normalized).sort()).toEqual(['body', 'status']);
  });

  it('whenLiveStatusDiverges_thenReportsCaseIdField', async () => {
    const { normalized } = await capture('sucesso');
    const found = compareOutcomes('sucesso', golden.casos.sucesso.antes, {
      status: 500,
      body: normalized.body,
    });
    expect(found.map((item) => `${item.caseId}.${item.field}`)).toEqual(['sucesso.status']);
  });

  it('whenLiveBodyDiffers_thenReportsCaseIdField', async () => {
    const { normalized } = await capture('sucesso');
    const found = compareOutcomes('sucesso', golden.casos.sucesso.antes, {
      status: normalized.status,
      body: { ...(normalized.body as Record<string, unknown>), extra: true },
    });
    expect(found.map((item) => `${item.caseId}.${item.field}`)).toEqual(['sucesso.body']);
  });

  it('whenFixtureFrozenByHuman_thenRf05MayBeDeclaredComplete', () => {
    expect(golden.status).toBe(FROZEN_BY_HUMANS);
    expect(isFrozenByHumans(golden), 'aprovação humana congela a fixture').toBe(true);
  });
});
