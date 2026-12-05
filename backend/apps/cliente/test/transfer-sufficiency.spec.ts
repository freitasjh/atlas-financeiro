import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { Pool } from 'pg';
import { loadB2Env } from './support/b2-gate';
import { applyClienteMigration } from './support/migrate';
import { configureEnv, signToken, type TestEnv } from './support/setup';
import {
  accountRow,
  balanceOf,
  countOwnTransactions,
  deleteWriteFixtures,
  seedWriteFixtures,
  startWriteApp,
} from './support/transfer-fixture';

/**
 * RF-02 — suficiência sob lock: origem nunca negativa; projeção < 0 ⇒ 409
 * `account-negative-balance` com rollback total; concorrência além do saldo ⇒
 * 1 vence + 1 com 409. (prova local, não produção; E2 aberto)
 */
const USER_A = randomUUID();
const USERS = [USER_A];
const A_SOURCE = randomUUID();
const A_TARGET = randomUUID();
const A_CONCURRENT = randomUUID();
const PAST = '2020-01-01';

describe('RF-02 — suficiência sob lock', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;
  let tokenA: string;

  async function seed(): Promise<void> {
    await deleteWriteFixtures(pool, USERS);
    await seedWriteFixtures(pool, {
      accounts: [
        accountRow({ id: A_SOURCE, userId: USER_A, initialBalanceCents: 1000 }),
        accountRow({ id: A_TARGET, userId: USER_A, initialBalanceCents: 0 }),
        accountRow({ id: A_CONCURRENT, userId: USER_A, initialBalanceCents: 100 }),
      ],
    });
  }

  function transfer(body: Record<string, unknown>) {
    return request(app.getHttpServer())
      .post('/transactions/transfer')
      .set('Authorization', `Bearer ${tokenA}`)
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

  beforeEach(seed);

  afterAll(async () => {
    await app?.close();
    if (pool) {
      await deleteWriteFixtures(pool, USERS);
      await pool.end();
    }
  });

  it('whenFundsAreInsufficient_then409WithNoRowAndBalancesIntact', async () => {
    const response = await transfer({
      sourceAccountId: A_CONCURRENT,
      targetAccountId: A_TARGET,
      amountCents: 101,
      date: PAST,
    }).expect(409);

    expect(response.body).toEqual({ version: 'v1', error: 'account-negative-balance' });
    expect(await countOwnTransactions(pool, USER_A)).toBe(0);
    expect((await balanceOf(pool, A_CONCURRENT)).currentCents).toBe(100);
    expect((await balanceOf(pool, A_TARGET)).currentCents).toBe(0);
  });

  it('whenConcurrentTransfersExceedBalance_thenOneWinsAndTheOtherGets409', async () => {
    const body = {
      sourceAccountId: A_SOURCE,
      targetAccountId: A_TARGET,
      amountCents: 700,
      date: PAST,
    };
    const [first, second] = await Promise.all([transfer(body), transfer(body)]);
    const statuses = [first.status, second.status].sort();
    expect(statuses).toEqual([201, 409]);
    const loser = first.status === 409 ? first : second;
    expect(loser.body).toEqual({ version: 'v1', error: 'account-negative-balance' });

    expect((await balanceOf(pool, A_SOURCE)).currentCents).toBe(300);
    expect((await balanceOf(pool, A_TARGET)).currentCents).toBe(700);
    expect(await countOwnTransactions(pool, USER_A)).toBe(2);
  });
});
