import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { Pool } from 'pg';
import { accountListEnvelope } from '@shared/v1';
import { loadB2Env } from './support/b2-gate';
import { applyClienteMigration } from './support/migrate';
import { configureEnv, signToken, type TestEnv } from './support/setup';
import {
  accountRow,
  deleteAccounts,
  seedAccounts,
  startAccountsApp,
} from './support/accounts-fixture';

/**
 * RF-01 — `GET /accounts`: uma query do dono, ordem `name ASC, id ASC`, 12
 * campos de `accountItem`, tabela vazia ⇒ `data: []`. Prova LOCAL; não é
 * afirmação de isolamento em produção (E2 aberto).
 */
const USER_A = randomUUID();
const USER_B = randomUUID();
const USERS = [USER_A, USER_B];
const ZETA = randomUUID();
const ALPHA = randomUUID();
const ALPHA_TWIN = randomUUID();
const B_ONLY = randomUUID();

describe('RF-01 — list do dono em uma query, ordem e lista vazia', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;
  let tokenA: string;
  let tokenB: string;
  let tokenEmpty: string;

  async function seed(): Promise<void> {
    await deleteAccounts(pool, USERS);
    await seedAccounts(pool, [
      accountRow({ id: ZETA, userId: USER_A, name: 'zeta' }),
      accountRow({ id: ALPHA, userId: USER_A, name: 'alpha', color: null, institution: null }),
      accountRow({ id: ALPHA_TWIN, userId: USER_A, name: 'alpha' }),
      accountRow({ id: B_ONLY, userId: USER_B, name: 'beta' }),
    ]);
  }

  function list(token: string, query = '') {
    return request(app.getHttpServer())
      .get(`/accounts${query}`)
      .set('Authorization', `Bearer ${token}`);
  }

  beforeAll(async () => {
    env = configureEnv();
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
    pool = new Pool({ connectionString: b2.CLIENTE_DATABASE_URL });
    await applyClienteMigration(pool);
    app = await startAccountsApp(env, pool);
    tokenA = signToken(env, { sub: USER_A, role: 'admin' });
    tokenB = signToken(env, { sub: USER_B, role: 'admin' });
    tokenEmpty = signToken(env, { sub: randomUUID(), role: 'admin' });
  });

  beforeEach(seed);

  afterAll(async () => {
    await app?.close();
    if (pool) {
      await deleteAccounts(pool, USERS);
      await pool.end();
    }
  });

  it('whenOwnerLists_thenOnlyOwnRowsOrderedByNameAndId', async () => {
    const response = await list(tokenA).expect(200);
    const parsed = accountListEnvelope.parse(response.body);

    const expectedOrder = [ALPHA, ALPHA_TWIN].sort();
    expect(parsed.data.map((item) => item.id)).toEqual([...expectedOrder, ZETA]);
    expect(parsed.data.map((item) => item.id)).not.toContain(B_ONLY);
    expect(parsed.data.every((item) => item.name !== 'beta')).toBe(true);
  });

  it('whenAccountHasNullableMetadata_thenEnvelopeReturnsExplicitNull', async () => {
    const response = await list(tokenA).expect(200);
    const parsed = accountListEnvelope.parse(response.body);
    const alpha = parsed.data.find((item) => item.id === ALPHA);

    expect(alpha).toMatchObject({
      color: null,
      institution: null,
      agency: null,
      accountNumber: null,
      accountDigit: null,
      isDefault: false,
      connectionStatus: 'manual',
      type: 'checking',
    });
    expect(alpha).not.toHaveProperty('userId');
    expect(alpha).not.toHaveProperty('user_id');
  });

  it('whenOtherOwnerLists_thenSeesOnlyItsOwnRow', async () => {
    const response = await list(tokenB).expect(200);
    expect(accountListEnvelope.parse(response.body).data.map((item) => item.id)).toEqual([
      B_ONLY,
    ]);
  });

  it('whenOwnerHasNoRows_thenReturns200WithEmptyData', async () => {
    const response = await list(tokenEmpty).expect(200);
    expect(response.body).toEqual({ version: 'v1', data: [] });
  });

  it('whenUnknownQueryIsSent_then400WithoutRows', async () => {
    await list(tokenA, '?page=2').expect(400);
  });

  it('whenTokenIsMissing_then401', async () => {
    await request(app.getHttpServer()).get('/accounts').expect(401);
  });

  it('whenSubIsNotUuid_then404WithoutEcho', async () => {
    const legacy = 'legacy-user-sem-uuid';
    const token = signToken(env, { sub: legacy, role: 'admin' });
    const response = await list(token).expect(404);
    expect(JSON.stringify(response.body)).toContain('account-not-found');
    expect(JSON.stringify(response.body)).not.toContain(legacy);
  });
});
