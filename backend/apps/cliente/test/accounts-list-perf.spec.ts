import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { accountListEnvelope } from '@shared/v1';
import { loadB2Env } from './support/b2-gate';
import { applyClienteMigration } from './support/migrate';
import { namedDbFor } from './support/c2-role';
import { configureEnv, createTestApp, signToken, type TestEnv } from './support/setup';
import { CLIENTE_DB } from '../src/database/database.tokens';
import { SESSION_STORE, createInMemorySessionStore } from '../src/auth/session-store';
import { AppModule } from '../src/app.module';

/**
 * NFR-04 — a lista executa UMA query do dono e o plano usa
 * `ix_accounts_user_name (user_id, name)`. Sem paginação/contagem/join e sem
 * `enable_seqscan=off`: o volume semeado faz o planner escolher o índice.
 */
const USER_A = randomUUID();
const USER_B = randomUUID();
const USERS = [USER_A, USER_B];
const A_ROWS = 400;
const B_ROWS = 40_000;

interface Captured {
  readonly query: string;
  readonly params: unknown[];
}

describe('NFR-04 — uma query de lista e índice de dono/nome', () => {
  let pool: Pool;
  let countingPool: Pool;
  let capture: Captured[] = [];
  let app: INestApplication;
  let env: TestEnv;
  let token: string;

  beforeAll(async () => {
    env = configureEnv();
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
    const dsn = b2.CLIENTE_DATABASE_URL as string;
    pool = new Pool({ connectionString: dsn });
    await applyClienteMigration(pool);
    await pool.query('DELETE FROM cliente.accounts WHERE user_id = ANY($1::uuid[])', [USERS]);
    for (const [userId, size] of [
      [USER_A, A_ROWS],
      [USER_B, B_ROWS],
    ] as const) {
      await pool.query(
        `INSERT INTO cliente.accounts (user_id, name, type)
         SELECT $1, 'conta_' || lpad(g::text, 6, '0'), 'checking'
           FROM generate_series(1, $2) AS g`,
        [userId, size],
      );
    }
    await pool.query('ANALYZE cliente.accounts');

    countingPool = new Pool({ connectionString: dsn });
    const named = namedDbFor(countingPool);
    app = await createTestApp(
      AppModule,
      CLIENTE_DB,
      {
        ...named,
        db: drizzle(countingPool, {
          logger: {
            logQuery: (query, params) => capture.push({ query, params: [...params] }),
          },
        }),
      },
      [{ token: SESSION_STORE, value: createInMemorySessionStore() }],
    );
    token = signToken(env, { sub: USER_A, role: 'admin' });
  });

  afterAll(async () => {
    await app?.close();
    if (pool) {
      await pool.query('DELETE FROM cliente.accounts WHERE user_id = ANY($1::uuid[])', [USERS]);
      await pool.end();
    }
    await countingPool?.end();
  });

  it('whenListRuns_thenExactlyOneOwnerQuerySelectsAccounts', async () => {
    capture = [];
    const response = await request(app.getHttpServer())
      .get('/accounts')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(accountListEnvelope.parse(response.body).data).toHaveLength(A_ROWS);
    const accountQueries = capture.filter((item) =>
      /from\s+"cliente"\."accounts"/i.test(item.query),
    );
    expect(accountQueries).toHaveLength(1);
    expect(accountQueries[0].query).toMatch(/order by/i);
  });

  it('whenOwnerQueryIsExplained_thenPlanUsesTheOwnerNameIndex', async () => {
    capture = [];
    await request(app.getHttpServer())
      .get('/accounts')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const list = capture.find((item) => /from\s+"cliente"\."accounts"/i.test(item.query));
    expect(list, 'query de lista capturada do service').toBeTruthy();
    const plan = await pool.query<{ 'QUERY PLAN': string }>(
      `EXPLAIN ${(list as Captured).query}`,
      (list as Captured).params,
    );
    expect(plan.rows.map((row) => row['QUERY PLAN']).join('\n')).toContain(
      'ix_accounts_user_name',
    );
  });
});
