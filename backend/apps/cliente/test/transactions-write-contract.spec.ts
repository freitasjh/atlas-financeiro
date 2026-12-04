import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { Pool } from 'pg';
import { loadB2Env } from './support/b2-gate';
import { applyClienteMigration } from './support/migrate';
import { configureEnv, signToken, type TestEnv } from './support/setup';
import {
  deleteWriteFixtures,
  seedWriteFixtures,
  startWriteApp,
} from './support/transactions-write-fixture';

/**
 * RF-07 — borda HTTP da escrita: `AuthGuard` (401 sem token), `:id`/`sub`
 * não-UUID ⇒ 404 fixo sem eco, corpo vazio ⇒ 400 `field='body'`, campo extra
 * ⇒ 400 nomeado.
 */
const USER_A = randomUUID();
const ACCOUNT = randomUUID();

describe('RF-07 — contrato HTTP da escrita (401/400/404)', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;
  let tokenA: string;

  beforeAll(async () => {
    env = configureEnv();
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
    pool = new Pool({ connectionString: b2.CLIENTE_DATABASE_URL });
    await applyClienteMigration(pool);
    await deleteWriteFixtures(pool, [USER_A]);
    await seedWriteFixtures(pool, {
      accounts: [{ id: ACCOUNT, userId: USER_A, initialBalanceCents: 1000 }],
    });
    app = await startWriteApp(env, pool);
    tokenA = signToken(env, { sub: USER_A, role: 'admin' });
  });

  afterAll(async () => {
    await app?.close();
    if (pool) {
      await deleteWriteFixtures(pool, [USER_A]);
      await pool.end();
    }
  });

  it('whenTokenIsMissing_then401OnAllFourWriteRoutes', async () => {
    const calls = [
      request(app.getHttpServer()).post('/transactions'),
      request(app.getHttpServer()).patch(`/transactions/${randomUUID()}`),
      request(app.getHttpServer()).delete(`/transactions/${randomUUID()}`),
      request(app.getHttpServer()).patch(`/transactions/${randomUUID()}/reconciled`),
    ];
    for (const call of calls) {
      await call.send({}).expect(401);
    }
  });

  it('whenIdIsNotUuid_then404WithoutEchoOnMutatingRoutes', async () => {
    const token = `Bearer ${tokenA}`;
    for (const call of [
      request(app.getHttpServer())
        .patch('/transactions/legacy-id')
        .set('Authorization', token)
        .send({ amountCents: 1 }),
      request(app.getHttpServer()).delete('/transactions/legacy-id').set('Authorization', token),
      request(app.getHttpServer())
        .patch('/transactions/legacy-id/reconciled')
        .set('Authorization', token)
        .send({ reconciled: true }),
    ]) {
      const response = await call.expect(404);
      expect(JSON.stringify(response.body)).toContain('transaction-not-found');
      expect(JSON.stringify(response.body)).not.toContain('legacy-id');
    }
  });

  it('whenPatchBodyIsEmpty_then400NamingBody', async () => {
    const response = await request(app.getHttpServer())
      .patch(`/transactions/${randomUUID()}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({})
      .expect(400);

    expect(response.body).toMatchObject({ version: 'v1', field: 'body' });
  });

  it('whenOwnerFieldIsSent_then400NamingIt', async () => {
    const response = await request(app.getHttpServer())
      .post('/transactions')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        accountId: ACCOUNT,
        amountCents: 1,
        type: 'expense',
        date: '2020-01-01',
        user_id: USER_A,
      })
      .expect(400);

    expect(response.body).toMatchObject({ version: 'v1', field: 'user_id' });
    expect(JSON.stringify(response.body)).not.toContain(USER_A);
  });
});
