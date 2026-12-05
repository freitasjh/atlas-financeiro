import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { Pool } from 'pg';
import { transferEnvelope } from '@shared/v1';
import { loadB2Env } from './support/b2-gate';
import { applyClienteMigration } from './support/migrate';
import { configureEnv, signToken, type TestEnv } from './support/setup';
import {
  accountRow,
  countOwnTransactions,
  deleteWriteFixtures,
  seedWriteFixtures,
  startWriteApp,
} from './support/transfer-fixture';

/**
 * RF-04 (HTTP) — `transferRequest` `strictObject` na borda: 201 parseia o
 * `transferEnvelope`; campo proibido/desconhecido ⇒ 400 nomeando; sem token ⇒
 * 401; `sub` não-UUID ⇒ 404 sem eco; schemas existentes intactos (aditivo).
 */
const USER_A = randomUUID();
const USERS = [USER_A];
const A_SOURCE = randomUUID();
const A_TARGET = randomUUID();
const PAST = '2020-01-01';

describe('RF-04 — contrato HTTP da transferência', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;
  let tokenA: string;

  function transfer(body: Record<string, unknown>, token: string = tokenA) {
    return request(app.getHttpServer())
      .post('/transactions/transfer')
      .set('Authorization', `Bearer ${token}`)
      .send(body);
  }

  beforeAll(async () => {
    env = configureEnv();
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
    pool = new Pool({ connectionString: b2.CLIENTE_DATABASE_URL });
    await applyClienteMigration(pool);
    app = await startWriteApp(env, pool);
    tokenA = signToken(env, { sub: USER_A, role: 'admin' });
  });

  beforeEach(async () => {
    await deleteWriteFixtures(pool, USERS);
    await seedWriteFixtures(pool, {
      accounts: [
        accountRow({ id: A_SOURCE, userId: USER_A, initialBalanceCents: 1000 }),
        accountRow({ id: A_TARGET, userId: USER_A, initialBalanceCents: 0 }),
      ],
    });
  });

  afterAll(async () => {
    await app?.close();
    if (pool) {
      await deleteWriteFixtures(pool, USERS);
      await pool.end();
    }
  });

  it('whenTransferBodyIsValid_then201ParsesTransferEnvelope', async () => {
    const response = await transfer({
      sourceAccountId: A_SOURCE,
      targetAccountId: A_TARGET,
      amountCents: 100,
      description: 'ok',
      date: PAST,
    }).expect(201);

    expect(() => transferEnvelope.parse(response.body)).not.toThrow();
  });

  it('whenOwnerOrGroupOrDestinationComesIn_then400NamingTheField', async () => {
    for (const key of ['user_id', 'splitGroupId', 'isTransfer', 'type', 'whatever']) {
      const response = await transfer({
        sourceAccountId: A_SOURCE,
        targetAccountId: A_TARGET,
        amountCents: 10,
        date: PAST,
        [key]: key === 'amountCents' ? 1 : 'x',
      }).expect(400);
      expect(response.body, key).toMatchObject({ version: 'v1', field: key });
    }
    expect(await countOwnTransactions(pool, USER_A)).toBe(0);
  });

  it('whenTokenIsAbsent_then401', async () => {
    await request(app.getHttpServer())
      .post('/transactions/transfer')
      .send({ sourceAccountId: A_SOURCE, targetAccountId: A_TARGET, amountCents: 10, date: PAST })
      .expect(401);
  });

  it('whenSubIsNotUuid_then404WithoutEcho', async () => {
    const token = signToken(env, { sub: 'nao-uuid', role: 'admin' });
    const response = await transfer(
      { sourceAccountId: A_SOURCE, targetAccountId: A_TARGET, amountCents: 10, date: PAST },
      token,
    ).expect(404);
    expect(JSON.stringify(response.body)).not.toContain('nao-uuid');
  });
});
