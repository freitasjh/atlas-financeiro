import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { Pool } from 'pg';
import { budgetEnvelope, budgetListEnvelope, fieldErrorEnvelopeSchema } from '@shared/v1';
import { AppModule } from '../src/app.module';
import { SESSION_STORE, createInMemorySessionStore } from '../src/auth/session-store';
import { CLIENTE_DB } from '../src/database/database.tokens';
import { configureEnv, createTestApp, signToken, type TestEnv } from './support/setup';
import { loadB2Env } from './support/b2-gate';
import { namedDbFor } from './support/c2-role';
import {
  applyBudgetsMigration,
  cleanBudgets,
  seedBudgetCategories,
} from './support/budgets-fixture';
import { applyClienteMigration } from './support/migrate';

const OWNER = randomUUID();
const OTHER = randomUUID();
const CATEGORY = randomUUID();
const OTHER_CATEGORY = randomUUID();
const PAYLOAD = { categoryId: CATEGORY, month: '2026-11-01', limitCents: 10000 };

interface Route {
  method: string;
  path: string;
}

function budgetRoutes(app: INestApplication): Route[] {
  const instance = app.getHttpAdapter().getInstance() as {
    router?: { stack: Array<{ route?: { path: string; methods: Record<string, boolean> } }> };
    _router?: { stack: Array<{ route?: { path: string; methods: Record<string, boolean> } }> };
  };
  const stack = (instance.router ?? instance._router)?.stack ?? [];
  const routes: Route[] = [];
  for (const layer of stack) {
    const route = layer.route;
    if (!route?.path.startsWith('/budgets')) continue;
    for (const method of Object.keys(route.methods)) {
      routes.push({ method: method.toUpperCase(), path: route.path });
    }
  }
  return routes.sort((a, b) => `${a.method} ${a.path}`.localeCompare(`${b.method} ${b.path}`));
}

/**
 * RF-01..RF-03 — CRUD no módulo `budgets` sob AuthGuard. Dono exclusivamente
 * de `Principal.sub`; 400 nomeia campo, 404 é fixo sem PII, 204 sem corpo.
 */
describe('RF-01..RF-03 — rotas /budgets sob AuthGuard', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;
  let token: string;
  let otherToken: string;

  beforeAll(async () => {
    env = configureEnv();
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
    pool = new Pool({ connectionString: b2.CLIENTE_DATABASE_URL });
    await applyClienteMigration(pool);
    await applyBudgetsMigration(pool);
    app = await createTestApp(AppModule, CLIENTE_DB, namedDbFor(pool), [
      { token: SESSION_STORE, value: createInMemorySessionStore() },
    ]);
    token = signToken(env, { sub: OWNER, role: 'admin' });
    otherToken = signToken(env, { sub: OTHER, role: 'admin' });
  });

  beforeEach(async () => {
    await cleanBudgets(pool, [OWNER, OTHER]);
    await seedBudgetCategories(pool, OWNER, [CATEGORY]);
    await seedBudgetCategories(pool, OTHER, [OTHER_CATEGORY]);
  });

  afterAll(async () => {
    await cleanBudgets(pool, [OWNER, OTHER]);
    await app?.close();
    await pool?.end();
  });

  function auth(authToken: string = token) {
    return {
      post: () =>
        request(app.getHttpServer()).post('/budgets').set('Authorization', `Bearer ${authToken}`),
      get: (query: string) =>
        request(app.getHttpServer())
          .get(`/budgets${query}`)
          .set('Authorization', `Bearer ${authToken}`),
      patch: (id: string) =>
        request(app.getHttpServer())
          .patch(`/budgets/${id}`)
          .set('Authorization', `Bearer ${authToken}`),
      delete: (id: string) =>
        request(app.getHttpServer())
          .delete(`/budgets/${id}`)
          .set('Authorization', `Bearer ${authToken}`),
    };
  }

  async function create(authToken = token, payload = PAYLOAD): Promise<string> {
    const response = await auth(authToken).post().send(payload).expect(201);
    return budgetEnvelope.parse(response.body).data.id;
  }

  it('whenRoutesEnumerated_thenExactlyFourRoutesAllUnderAuthGuard', async () => {
    expect(budgetRoutes(app)).toEqual([
      { method: 'DELETE', path: '/budgets/:id' },
      { method: 'GET', path: '/budgets' },
      { method: 'PATCH', path: '/budgets/:id' },
      { method: 'POST', path: '/budgets' },
    ]);
    const server = app.getHttpServer();
    await request(server).get('/budgets?month=2026-11-01').expect(401);
    await request(server).post('/budgets').send(PAYLOAD).expect(401);
    await request(server).patch(`/budgets/${randomUUID()}`).send({ limitCents: 1 }).expect(401);
    await request(server).delete(`/budgets/${randomUUID()}`).expect(401);
  });

  it('whenCreated_then201EnvelopePersistsOwnerFromTokenOnly', async () => {
    const response = await auth().post().send(PAYLOAD).expect(201);
    const parsed = budgetEnvelope.parse(response.body);
    expect(parsed.data).toMatchObject({
      categoryId: CATEGORY,
      month: '2026-11-01',
      limitCents: 10000,
    });
    expect(Object.keys(parsed.data).sort()).toEqual([
      'categoryId',
      'id',
      'limitCents',
      'month',
    ]);
    expect(JSON.stringify(parsed)).not.toContain(OWNER);

    const stored = await pool.query<{ user_id: string }>(
      'SELECT user_id FROM cliente.budgets WHERE id = $1',
      [parsed.data.id],
    );
    expect(stored.rows[0].user_id).toBe(OWNER);
  });

  it('whenListedWithMonth_thenSingleEnvelopeEmbedsSpentCentsWithoutOwner', async () => {
    await create();
    const response = await auth().get('?month=2026-11-01').expect(200);
    const parsed = budgetListEnvelope.parse(response.body);
    expect(parsed.data).toHaveLength(1);
    expect(parsed.data[0]).toMatchObject({
      categoryId: CATEGORY,
      month: '2026-11-01',
      limitCents: 10000,
      spentCents: 0,
    });
    expect(Object.keys(parsed.data[0]).sort()).toEqual([
      'categoryId',
      'id',
      'limitCents',
      'month',
      'spentCents',
    ]);
    expect(JSON.stringify(parsed)).not.toContain(OWNER);
  });

  it('whenPatched_then200AndOnlyMonthAndLimitChange', async () => {
    const id = await create();
    const response = await auth()
      .patch(id)
      .send({ month: '2026-12-01', limitCents: 250 })
      .expect(200);
    expect(budgetEnvelope.parse(response.body).data).toMatchObject({
      id,
      month: '2026-12-01',
      limitCents: 250,
    });
    const stored = await pool.query<{ month: string; limit_cents: string }>(
      'SELECT month::text, limit_cents::text FROM cliente.budgets WHERE id = $1',
      [id],
    );
    expect(stored.rows[0]).toMatchObject({ month: '2026-12-01', limit_cents: '250' });
  });

  it('whenDeleted_then204WithoutBodyAndMissingIdThen404', async () => {
    const id = await create();
    const response = await auth().delete(id).expect(204);
    expect(response.body).toEqual({});
    await auth().delete(id).expect(404);
    const stored = await pool.query('SELECT 1 FROM cliente.budgets WHERE id = $1', [id]);
    expect(stored.rowCount).toBe(0);
  });

  it('whenIdentityOrReadOnlyFieldSent_then400NamesTheFieldAndNothingPersisted', async () => {
    for (const field of ['user_id', 'tenant_id', 'spentCents', 'id']) {
      const response = await auth()
        .post()
        .send({ ...PAYLOAD, [field]: randomUUID() })
        .expect(400);
      expect(fieldErrorEnvelopeSchema.parse(response.body).field, field).toBe(field);
    }
    const stored = await pool.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM cliente.budgets WHERE user_id = $1',
      [OWNER],
    );
    expect(stored.rows[0].n).toBe(0);
  });

  it('whenMonthIsInvalidOnReadOrWrite_then400NamesMonth', async () => {
    for (const month of ['2026-11-05', '2026-13-01', 'not-a-date']) {
      const read = await auth().get(`?month=${month}`).expect(400);
      expect(fieldErrorEnvelopeSchema.parse(read.body).field).toBe('month');
      const write = await auth().post().send({ ...PAYLOAD, month }).expect(400);
      expect(fieldErrorEnvelopeSchema.parse(write.body).field).toBe('month');
    }
  });

  it('whenLimitIsInvalid_then400NamesLimitCents', async () => {
    for (const limitCents of [0, -1, 1.5]) {
      const response = await auth()
        .post()
        .send({ ...PAYLOAD, limitCents })
        .expect(400);
      expect(fieldErrorEnvelopeSchema.parse(response.body).field).toBe('limitCents');
    }
  });

  it('whenCategoryBelongsToOtherOwner_then404FixedWithoutPii', async () => {
    const response = await auth()
      .post()
      .send({ ...PAYLOAD, categoryId: OTHER_CATEGORY })
      .expect(404);
    expect(response.body.message).toBe('category-not-found');
    expect(JSON.stringify(response.body)).not.toContain(OTHER);
    const stored = await pool.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM cliente.budgets WHERE category_id = $1',
      [OTHER_CATEGORY],
    );
    expect(stored.rows[0].n).toBe(0);
  });

  it('whenBudgetBelongsToOtherOwner_thenPatchAndDeleteAre404Fixed', async () => {
    const id = await create(otherToken, { ...PAYLOAD, categoryId: OTHER_CATEGORY });
    for (const response of [
      await auth().patch(id).send({ limitCents: 200 }).expect(404),
      await auth().delete(id).expect(404),
    ]) {
      expect(response.body.message).toBe('budget-not-found');
      expect(JSON.stringify(response.body)).not.toContain(OTHER);
    }
    const stored = await pool.query<{ limit_cents: string }>(
      'SELECT limit_cents::text FROM cliente.budgets WHERE id = $1',
      [id],
    );
    expect(stored.rows[0].limit_cents).toBe('10000');
  });

  it('whenSubIsNotUuid_then404FixedWithoutEcho', async () => {
    const legacy = 'usuario-sem-uuid';
    const response = await request(app.getHttpServer())
      .get('/budgets?month=2026-11-01')
      .set('Authorization', `Bearer ${signToken(env, { sub: legacy, role: 'admin' })}`)
      .expect(404);
    expect(response.body.message).toBe('budget-not-found');
    expect(JSON.stringify(response.body)).not.toContain(legacy);
  });
});
