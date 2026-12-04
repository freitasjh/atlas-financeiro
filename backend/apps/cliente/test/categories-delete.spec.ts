import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { Pool } from 'pg';
import { AppModule } from '../src/app.module';
import { SESSION_STORE, createInMemorySessionStore } from '../src/auth/session-store';
import { CLIENTE_DB } from '../src/database/database.tokens';
import { loadB2Env } from './support/b2-gate';
import { applyClienteMigration } from './support/migrate';
import { namedDbFor } from './support/c2-role';
import { configureEnv, createTestApp, signToken, type TestEnv } from './support/setup';

/**
 * RF-05 — delete atômico e EM SOMBRA (frontend não fia). Guard → contagem →
 * DELETE na mesma transação; uso > 0 ⇒ 409 com contagem e 0 remoção; DELETE
 * de 0 linhas (corrida) ⇒ 404, nunca sucesso silencioso.
 */
const USER_A = randomUUID();
const USER_B = randomUUID();
const A_FREE = randomUUID();
const A_USED = randomUUID();
const B_OWN = randomUUID();
const USERS = [USER_A, USER_B];

describe('categories delete — RF-05', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;
  let tokenA: string;

  async function seed(): Promise<void> {
    await pool.query(
      'DELETE FROM cliente.transactions WHERE user_id = ANY($1::uuid[])',
      [USERS],
    );
    await pool.query(
      'DELETE FROM cliente.categories WHERE user_id = ANY($1::uuid[])',
      [USERS],
    );
    await pool.query(
      `INSERT INTO cliente.categories (id, user_id, name, type) VALUES
        ($1, $2, 'Livre', 'expense'),
        ($3, $2, 'Em uso', 'expense'),
        ($4, $5, 'Do B', 'expense')`,
      [A_FREE, USER_A, A_USED, B_OWN, USER_B],
    );
    await pool.query(
      `INSERT INTO cliente.transactions
         (id, user_id, category_id, account_id, amount_cents, type, date) VALUES
        ($1, $2, $3, gen_random_uuid(), 0, 'expense', '2026-01-01'),
        ($4, $2, $3, gen_random_uuid(), 0, 'expense', '2026-01-01')`,
      [randomUUID(), USER_A, A_USED, randomUUID()],
    );
  }

  function remove(id: string) {
    return request(app.getHttpServer())
      .delete(`/categories/${id}`)
      .set('Authorization', `Bearer ${tokenA}`);
  }

  beforeAll(async () => {
    env = configureEnv();
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
    pool = new Pool({ connectionString: b2.CLIENTE_DATABASE_URL });
    await applyClienteMigration(pool);
    app = await createTestApp(AppModule, CLIENTE_DB, namedDbFor(pool), [
      { token: SESSION_STORE, value: createInMemorySessionStore() },
    ]);
    tokenA = signToken(env, { sub: USER_A, role: 'admin' });
  });

  beforeEach(seed);

  afterAll(async () => {
    await app?.close();
    if (pool) {
      await pool.query(
        'DELETE FROM cliente.transactions WHERE user_id = ANY($1::uuid[])',
        [USERS],
      );
      await pool.query(
        'DELETE FROM cliente.categories WHERE user_id = ANY($1::uuid[])',
        [USERS],
      );
      await pool.end();
    }
  });

  it('whenUsageIsZero_then204AndRemovesRow', async () => {
    const response = await remove(A_FREE).expect(204);

    expect(response.text).toBe('');
    const stored = await pool.query('SELECT 1 FROM cliente.categories WHERE id = $1', [A_FREE]);
    expect(stored.rowCount).toBe(0);
  });

  it('whenUsageIsPositive_then409WithCountAndKeepsRow', async () => {
    const response = await remove(A_USED).expect(409);

    expect(response.body).toEqual({
      version: 'v1',
      error: 'category-in-use',
      usageCount: 2,
    });
    const stored = await pool.query('SELECT 1 FROM cliente.categories WHERE id = $1', [A_USED]);
    expect(stored.rowCount).toBe(1);
  });

  it('whenCategoryBelongsToAnotherOwner_then404WithoutRemovalOrPii', async () => {
    const response = await remove(B_OWN).expect(404);

    const serialized = JSON.stringify(response.body);
    expect(serialized).toContain('category-not-found');
    expect(serialized).not.toContain(B_OWN);
    expect(serialized).not.toContain(USER_B);
    const stored = await pool.query('SELECT 1 FROM cliente.categories WHERE id = $1', [B_OWN]);
    expect(stored.rowCount).toBe(1);
  });

  it('whenIdIsNotUuid_then404', async () => {
    const response = await remove('nao-e-uuid').expect(404);

    expect(JSON.stringify(response.body)).toContain('category-not-found');
  });

  it('whenUsageBelongsToAnotherUser_thenDoesNotBlockDeletion', async () => {
    await pool.query(
      `INSERT INTO cliente.transactions
         (id, user_id, category_id, account_id, amount_cents, type, date)
       VALUES ($1, $2, $3, gen_random_uuid(), 0, 'expense', '2026-01-01')`,
      [randomUUID(), USER_B, A_FREE],
    );

    await remove(A_FREE).expect(204);
  });

  it('whenTwoDeletesRaceOnSameRow_thenOne204AndOne404AndRowIsGone', async () => {
    const [first, second] = await Promise.all([remove(A_FREE), remove(A_FREE)]);

    expect([first.status, second.status].sort()).toEqual([204, 404]);
    const stored = await pool.query('SELECT 1 FROM cliente.categories WHERE id = $1', [A_FREE]);
    expect(stored.rowCount).toBe(0);
  });
});
