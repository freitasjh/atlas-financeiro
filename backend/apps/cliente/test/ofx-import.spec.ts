import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import type { Pool } from 'pg';
import { ofxImportEnvelope } from '@shared/v1';
import { configureEnv, signToken, type TestEnv } from './support/setup';
import {
  cleanupOfxFixtures,
  ofxRow,
  ofxTestPool,
  seedOfxFixtures,
  startOfxApp,
} from './support/ofx-fixture';

/** RF-01..RF-06/NFR-02 — borda real, banco real, dois donos, envelopes nomeados. */
const USER_A = randomUUID();
const USER_B = randomUUID();
const USERS = [USER_A, USER_B];
const A_ACCOUNT = randomUUID();
const B_ACCOUNT = randomUUID();
const A_CATEGORY = randomUUID();
const B_CATEGORY = randomUUID();
const HASH_A = 'd'.repeat(64);

describe('POST /ofx/import — integração HTTP com banco real', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;
  let tokenA: string;
  let tokenB: string;

  function post(body: Record<string, unknown>, token?: string) {
    const call = request(app.getHttpServer()).post('/ofx/import');
    return token ? call.set('Authorization', `Bearer ${token}`).send(body) : call.send(body);
  }

  async function count(userId: string, hash: string): Promise<number> {
    const result = await pool.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM cliente.transactions WHERE user_id = $1 AND dedup_hash = $2',
      [userId, hash],
    );
    return result.rows[0]?.n ?? 0;
  }

  beforeAll(async () => {
    env = configureEnv();
    pool = await ofxTestPool();
    app = await startOfxApp(env, pool);
    tokenA = signToken(env, { sub: USER_A, role: 'admin' });
    tokenB = signToken(env, { sub: USER_B, role: 'admin' });
  });

  beforeEach(async () => {
    await cleanupOfxFixtures(pool, USERS);
    await seedOfxFixtures(pool, [
      { userId: USER_A, accountId: A_ACCOUNT, categoryId: A_CATEGORY },
      { userId: USER_B, accountId: B_ACCOUNT, categoryId: B_CATEGORY },
    ]);
  });

  afterAll(async () => {
    await app?.close();
    if (pool) {
      await cleanupOfxFixtures(pool, USERS);
      await pool.end();
    }
  });

  it('whenValidRows_then201WithReconciledRowsAndRecalculatedBalance', async () => {
    const response = await post({ accountId: A_ACCOUNT, rows: [ofxRow(HASH_A)] }, tokenA).expect(201);
    expect(ofxImportEnvelope.parse(response.body).data).toEqual({
      inserted: 1,
      duplicates: 0,
      failed: 0,
      aborted: 0,
      errors: [],
    });

    const stored = await pool.query<{
      user_id: string;
      reconciled: boolean;
      is_transfer: boolean;
      fitid: string | null;
      dedup_hash: string | null;
      category_id: string | null;
    }>(
      `SELECT user_id, reconciled, is_transfer, fitid, dedup_hash, category_id
         FROM cliente.transactions WHERE dedup_hash = $1`,
      [HASH_A],
    );
    expect(stored.rows[0]).toEqual({
      user_id: USER_A,
      reconciled: true,
      is_transfer: false,
      fitid: 'FITID-1',
      dedup_hash: HASH_A,
      category_id: null,
    });
    const balance = await pool.query<{ cents: string }>(
      'SELECT current_balance_cents::text AS cents FROM cliente.accounts WHERE id = $1',
      [A_ACCOUNT],
    );
    expect(balance.rows[0]?.cents).toBe('9900');
  });

  it('whenReimported_thenDuplicatesAreCountedWithoutNewRows', async () => {
    await post({ accountId: A_ACCOUNT, rows: [ofxRow(HASH_A)] }, tokenA).expect(201);
    const response = await post({ accountId: A_ACCOUNT, rows: [ofxRow(HASH_A)] }, tokenA).expect(201);
    expect(response.body.data).toMatchObject({ inserted: 0, duplicates: 1 });
    expect(await count(USER_A, HASH_A)).toBe(1);
  });

  it('whenTwoOwnersUseTheSameHash_thenBothRowsAreAccepted', async () => {
    await post({ accountId: A_ACCOUNT, rows: [ofxRow(HASH_A)] }, tokenA).expect(201);
    await post({ accountId: B_ACCOUNT, rows: [ofxRow(HASH_A)] }, tokenB).expect(201);
    expect(await count(USER_A, HASH_A)).toBe(1);
    expect(await count(USER_B, HASH_A)).toBe(1);
  });

  it('whenDateIsMmDd_then400NamedInvalidDateWithoutWrite', async () => {
    const response = await post(
      { accountId: A_ACCOUNT, rows: [ofxRow(HASH_A, { date: '01/02/2020' })] },
      tokenA,
    ).expect(400);
    expect(JSON.stringify(response.body)).toContain('invalid-date');
    expect(await count(USER_A, HASH_A)).toBe(0);
  });

  it('whenOwnerFieldsAreSent_then400NamesTheFieldWithoutWrite', async () => {
    const response = await post(
      { accountId: A_ACCOUNT, userId: USER_B, rows: [ofxRow(HASH_A)] },
      tokenA,
    ).expect(400);
    expect(JSON.stringify(response.body)).toContain('userId');
    expect(await count(USER_A, HASH_A)).toBe(0);
  });

  it('whenAccountBelongsToOtherOwner_then404FixedWithoutPii', async () => {
    const response = await post({ accountId: B_ACCOUNT, rows: [ofxRow(HASH_A)] }, tokenA).expect(404);
    const body = JSON.stringify(response.body);
    expect(body).toContain('account-not-found');
    expect(body).not.toContain(B_ACCOUNT);
    expect(await count(USER_A, HASH_A)).toBe(0);
    expect(await count(USER_B, HASH_A)).toBe(0);
  });

  it('whenCategoryBelongsToOtherOwner_then404FixedWithoutPii', async () => {
    const response = await post(
      { accountId: A_ACCOUNT, rows: [ofxRow(HASH_A, { category_id: B_CATEGORY })] },
      tokenA,
    ).expect(404);
    const body = JSON.stringify(response.body);
    expect(body).toContain('category-not-found');
    expect(body).not.toContain(B_CATEGORY);
    expect(await count(USER_A, HASH_A)).toBe(0);
  });

  it('whenTokenIsAbsent_then401FromAuthGuard', async () => {
    await post({ accountId: A_ACCOUNT, rows: [ofxRow(HASH_A)] }).expect(401);
  });

  it('whenBodyExceedsParserLimit_thenNamedEnvelopeHasCorsAndNoPii', async () => {
    const response = await request(app.getHttpServer())
      .post('/ofx/import')
      .set('Origin', 'http://localhost:5173')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        accountId: A_ACCOUNT,
        rows: [ofxRow('f'.repeat(64), { description: 'x'.repeat(2 * 1024 * 1024) })],
      })
      .expect(400);
    expect(response.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(response.body).toEqual({ version: 'v1', error: 'import-limit-exceeded' });
    expect(response.text).not.toContain('x'.repeat(200));
  });

  it('whenOfxPayloadIsBelow2Mb_thenParserAcceptsAndContractValidates', async () => {
    const response = await post(
      { accountId: A_ACCOUNT, rows: [ofxRow('f'.repeat(64), { description: 'x'.repeat(1536 * 1024) })] },
      tokenA,
    ).expect(400);
    expect(JSON.stringify(response.body)).toContain('description');
    expect(JSON.stringify(response.body)).not.toContain('import-limit-exceeded');
  });

  it('whenOtherRouteExceedsDefaultLimit_then413Remains', async () => {
    const response = await request(app.getHttpServer())
      .post('/transactions')
      .set('Origin', 'http://localhost:5173')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ description: 'x'.repeat(150 * 1024) })
      .expect(413);
    expect(response.status).toBe(413);
    expect(response.text).not.toContain('x'.repeat(200));
  });

  it('whenRowsExceed5000_thenNamedErrorWithoutPii', async () => {
    const rows = Array.from({ length: 5001 }, () =>
      ofxRow('f'.repeat(64), { description: 'ok' }),
    );
    const response = await post({ accountId: A_ACCOUNT, rows }, tokenA).expect(400);
    expect(JSON.stringify(response.body)).toContain('import-limit-exceeded');
    expect(await count(USER_A, 'f'.repeat(64))).toBe(0);
  });

  it('whenSubIsNotUuid_then404FixedWithoutEcho', async () => {
    const token = signToken(env, { sub: 'not-a-uuid', role: 'admin' });
    const response = await post({ accountId: A_ACCOUNT, rows: [ofxRow(HASH_A)] }, token).expect(404);
    expect(JSON.stringify(response.body)).not.toContain('not-a-uuid');
  });
});
