import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { Pool } from 'pg';
import { fieldErrorEnvelopeSchema, ruleListEnvelope } from '@shared/v1';
import { AppModule } from '../src/app.module';
import { SESSION_STORE, createInMemorySessionStore } from '../src/auth/session-store';
import { CLIENTE_DB } from '../src/database/database.tokens';
import { loadB2Env } from './support/b2-gate';
import { applyClienteMigration, applyRulesMigration } from './support/migrate';
import { namedDbFor } from './support/c2-role';
import { configureEnv, createTestApp, signToken, type TestEnv } from './support/setup';

const USER_A = randomUUID();
const USER_B = randomUUID();
const USER_C = randomUUID();
const USERS = [USER_A, USER_B, USER_C];

interface Seed {
  readonly id: string;
  readonly owner: string;
  readonly keyword: string;
  readonly category: string;
  readonly priority: number;
}

const A_ZEBRA = { id: '00000000-0000-4000-8000-00000000a001', owner: USER_A, keyword: 'zebra', category: randomUUID(), priority: 0 };
const A_UBER_HIGH = { id: '00000000-0000-4000-8000-00000000a003', owner: USER_A, keyword: 'uber', category: randomUUID(), priority: 1 };
const A_UBER_LOW = { id: '00000000-0000-4000-8000-00000000a002', owner: USER_A, keyword: 'uber', category: randomUUID(), priority: 1 };
const A_ALFA = { id: '00000000-0000-4000-8000-00000000a004', owner: USER_A, keyword: 'alfa', category: randomUUID(), priority: 1 };
const B_ONE = { id: '00000000-0000-4000-8000-00000000b001', owner: USER_B, keyword: 'beta', category: randomUUID(), priority: 0 };
const B_TWO = { id: '00000000-0000-4000-8000-00000000b002', owner: USER_B, keyword: 'alfa', category: randomUUID(), priority: 0 };
const SEEDS: Seed[] = [A_ZEBRA, A_UBER_HIGH, A_UBER_LOW, A_ALFA, B_ONE, B_TWO];

/**
 * RF-05 / D-05 — `GET /rules` sob AuthGuard, dono exclusivamente de
 * `Principal.sub`, ordem congelada `priority ASC, keyword ASC, id ASC` e
 * contrato v1 estrito. PG real; dois donos; nenhuma leitura cruzada.
 */
describe('RF-05 — GET /rules por dono em PG real', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;
  let tokenA: string;
  let tokenB: string;
  let tokenC: string;
  let tokenNotUuid: string;

  beforeAll(async () => {
    env = configureEnv();
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
    pool = new Pool({ connectionString: b2.CLIENTE_DATABASE_URL });
    await applyClienteMigration(pool);
    await applyRulesMigration(pool);
    await pool.query('DELETE FROM cliente.rules WHERE user_id = ANY($1::uuid[])', [USERS]);
    for (const seed of SEEDS) {
      await pool.query(
        `INSERT INTO cliente.rules (id, user_id, keyword, target_category_id, priority)
         VALUES ($1::uuid, $2::uuid, $3::text, $4::uuid, $5::int)`,
        [seed.id, seed.owner, seed.keyword, seed.category, seed.priority],
      );
    }
    app = await createTestApp(AppModule, CLIENTE_DB, namedDbFor(pool), [
      { token: SESSION_STORE, value: createInMemorySessionStore() },
    ]);
    tokenA = signToken(env, { sub: USER_A, role: 'user' });
    tokenB = signToken(env, { sub: USER_B, role: 'user' });
    tokenC = signToken(env, { sub: USER_C, role: 'user' });
    tokenNotUuid = signToken(env, { sub: 'not-a-uuid', role: 'user' });
  });

  afterAll(async () => {
    await app?.close();
    if (pool) {
      await pool.query('DELETE FROM cliente.rules WHERE user_id = ANY($1::uuid[])', [USERS]);
      await pool.end();
    }
  });

  it('whenOwnerACalls_thenOnlyARulesInPriorityKeywordIdOrder', async () => {
    const response = await request(app.getHttpServer())
      .get('/rules')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);

    const parsed = ruleListEnvelope.parse(response.body);
    expect(parsed.data.map((item) => item.keyword)).toEqual([
      'zebra',
      'alfa',
      'uber',
      'uber',
    ]);
    // Mesmo keyword/priority: o id desempata (a002 antes de a003).
    expect(parsed.data.map((item) => item.targetCategoryId)).toEqual([
      A_ZEBRA.category,
      A_ALFA.category,
      A_UBER_LOW.category,
      A_UBER_HIGH.category,
    ]);
    expect(parsed.data.map((item) => item.priority)).toEqual([0, 1, 1, 1]);
    for (const item of parsed.data) {
      expect(Object.keys(item).sort()).toEqual(['keyword', 'priority', 'targetCategoryId']);
    }
  });

  it('whenOwnerBCalls_thenOnlyBRulesAndNoCrossRead', async () => {
    const response = await request(app.getHttpServer())
      .get('/rules')
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(200);

    const parsed = ruleListEnvelope.parse(response.body);
    expect(parsed.data.map((item) => item.keyword)).toEqual(['alfa', 'beta']);
    expect(parsed.data.map((item) => item.targetCategoryId)).toEqual([
      B_TWO.category,
      B_ONE.category,
    ]);
    const aCategories = [A_ZEBRA, A_UBER_HIGH, A_UBER_LOW, A_ALFA].map((seed) => seed.category);
    expect(aCategories.some((category) => parsed.data.some((item) => item.targetCategoryId === category))).toBe(false);
  });

  it('whenOwnerHasNoRules_thenEmptyVersionedEnvelope', async () => {
    const response = await request(app.getHttpServer())
      .get('/rules')
      .set('Authorization', `Bearer ${tokenC}`)
      .expect(200);

    expect(response.body).toEqual({ version: 'v1', data: [] });
  });

  it('whenNoBearer_then401WithoutData', async () => {
    const response = await request(app.getHttpServer()).get('/rules').expect(401);
    expect(JSON.stringify(response.body)).not.toContain('zebra');
    expect(response.body).not.toHaveProperty('data');
  });

  it('whenSubIsNotUuid_then404FixedWithoutEcho', async () => {
    const response = await request(app.getHttpServer())
      .get('/rules')
      .set('Authorization', `Bearer ${tokenNotUuid}`)
      .expect(404);

    expect(response.body).toEqual({ version: 'v1', error: 'rules-not-found' });
    expect(JSON.stringify(response.body)).not.toContain('not-a-uuid');
  });

  it('whenQueryCarriesOwnerOrExtra_then400NamesField', async () => {
    for (const forbidden of ['userId', 'user_id', 'sub', 'owner', 'tenant_id', 'role']) {
      const response = await request(app.getHttpServer())
        .get(`/rules?${forbidden}=${randomUUID()}`)
        .set('Authorization', `Bearer ${tokenA}`)
        .expect(400);

      const parsed = fieldErrorEnvelopeSchema.parse(response.body);
      expect(parsed.field, `${forbidden} deve ser nomeado`).toBe(forbidden);
    }
  });
});
