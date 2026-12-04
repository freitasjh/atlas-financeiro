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
  deleteWriteFixtures,
  seedWriteFixtures,
  startWriteApp,
} from './support/transactions-write-fixture';

/**
 * RF-03 — `DELETE /transactions/:id`: 204 sem corpo, linha removida e saldo
 * recalculado na mesma transação; ausente/estrangeira ⇒ 404 (divergência
 * deliberada do legado), nunca sucesso silencioso.
 */
const USER_A = randomUUID();
const USER_B = randomUUID();
const USERS = [USER_A, USER_B];
const A_ACCOUNT = randomUUID();
const B_ACCOUNT = randomUUID();
const TX_ID = randomUUID();
const B_TX_ID = randomUUID();
const PAST = '2020-01-01';

describe('RF-03 — delete transacional do dono com 404 fixo', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;
  let tokenA: string;

  async function seed(): Promise<void> {
    await deleteWriteFixtures(pool, USERS);
    await seedWriteFixtures(pool, {
      accounts: [
        accountRow({
          id: A_ACCOUNT,
          userId: USER_A,
          initialBalanceCents: 1000,
          currentBalanceCents: 900,
        }),
        accountRow({ id: B_ACCOUNT, userId: USER_B, initialBalanceCents: 500 }),
      ],
      transactions: [
        { id: TX_ID, userId: USER_A, accountId: A_ACCOUNT, amountCents: 100, date: PAST },
        { id: B_TX_ID, userId: USER_B, accountId: B_ACCOUNT, amountCents: 100, date: PAST },
      ],
    });
  }

  function remove(id: string, token: string = tokenA) {
    return request(app.getHttpServer())
      .delete(`/transactions/${id}`)
      .set('Authorization', `Bearer ${token}`);
  }

  async function exists(id: string): Promise<boolean> {
    const result = await pool.query('SELECT 1 FROM cliente.transactions WHERE id = $1', [id]);
    return (result.rowCount ?? 0) > 0;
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

  it('whenOwnerDeletes_then204WithoutBodyAndBalanceIsRecalculated', async () => {
    const response = await remove(TX_ID).expect(204);

    expect(response.text).toBe('');
    expect(await exists(TX_ID)).toBe(false);
    expect((await balanceOf(pool, A_ACCOUNT)).currentCents).toBe(1000);
  });

  it('whenRowIsAbsent_then404AndNoSideEffect', async () => {
    const response = await remove(randomUUID()).expect(404);

    expect(JSON.stringify(response.body)).toContain('transaction-not-found');
  });

  it('whenRowBelongsToAnotherOwner_then404WithoutPiiAndRowSurvives', async () => {
    const response = await remove(B_TX_ID).expect(404);

    const serialized = JSON.stringify(response.body);
    expect(serialized).toContain('transaction-not-found');
    expect(serialized).not.toContain(B_TX_ID);
    expect(await exists(B_TX_ID)).toBe(true);
  });

  it('whenIdIsNotUuid_then404WithoutEcho', async () => {
    const response = await remove('legacy-id').expect(404);

    expect(JSON.stringify(response.body)).toContain('transaction-not-found');
    expect(JSON.stringify(response.body)).not.toContain('legacy-id');
  });

  it('whenDeleteIsRepeated_thenFirst204AndSecond404', async () => {
    await remove(TX_ID).expect(204);
    await remove(TX_ID).expect(404);
  });
});
