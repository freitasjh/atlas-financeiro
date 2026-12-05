import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { AppModule } from '../src/app.module';
import { SESSION_STORE, createInMemorySessionStore } from '../src/auth/session-store';
import { CLIENTE_DB, type NamedDatabase } from '../src/database/database.tokens';
import { loadB2Env } from './support/b2-gate';
import { applyClienteMigration } from './support/migrate';
import { configureEnv, createTestApp, signToken, type TestEnv } from './support/setup';
import {
  accountRow,
  deleteWriteFixtures,
  seedWriteFixtures,
} from './support/transfer-fixture';

/**
 * NFR-04 — 1 transferência = 1 statement de INSERT (2 linhas) + 1 SELECT
 * agregado de recalc (GROUP BY), sem SELECT por conta (sem N+1) e sem loop
 * HTTP interno. (prova local, não produção; E2 aberto)
 */
const USER_A = randomUUID();
const USERS = [USER_A];
const A_SOURCE = randomUUID();
const A_TARGET = randomUUID();
const PAST = '2020-01-01';
const SERVICE = path.resolve(process.cwd(), 'apps/cliente/src/transactions/transactions.service.ts');

describe('NFR-04 — locks + recalc agregado sem N+1', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;
  let tokenA: string;
  let statements: string[] = [];

  beforeAll(async () => {
    env = configureEnv();
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
    pool = new Pool({ connectionString: b2.CLIENTE_DATABASE_URL });
    await applyClienteMigration(pool);

    await deleteWriteFixtures(pool, USERS);
    await seedWriteFixtures(pool, {
      accounts: [
        accountRow({ id: A_SOURCE, userId: USER_A, initialBalanceCents: 1000 }),
        accountRow({ id: A_TARGET, userId: USER_A, initialBalanceCents: 0 }),
      ],
    });

    // Logger do Drizzle captura o SQL REAL da transferência, sem tocar no pool.
    const db = drizzle(pool, {
      logger: { logQuery: (query: string) => void statements.push(query) },
    });
    const named: NamedDatabase = {
      token: CLIENTE_DB,
      schema: 'cliente',
      role: 'cliente_app_role',
      url: '',
      pool,
      db,
      probe: async () => true,
    } as unknown as NamedDatabase;
    const { createTestApp: build } = await import('./support/setup');
    app = await build(AppModule, CLIENTE_DB, named, [
      { token: SESSION_STORE, value: createInMemorySessionStore() },
    ]);
    tokenA = signToken(env, { sub: USER_A, role: 'admin' });
  });

  function isInsertIntoTransactions(statement: string): boolean {
    return /insert\s+into\s+"?cliente"?\.?"?transactions"?/i.test(statement);
  }

  function isSelectFromTransactions(statement: string): boolean {
    return (
      /from\s+"?cliente"?\.?"?transactions"?/i.test(statement) && /^[\s(]*select/i.test(statement)
    );
  }

  afterAll(async () => {
    await app?.close();
    if (pool) {
      await deleteWriteFixtures(pool, USERS);
      await pool.end();
    }
  });

  it('whenTransferRuns_thenOneInsertAndOneAggregateRecalc', async () => {
    statements = [];
    await request(app.getHttpServer())
      .post('/transactions/transfer')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ sourceAccountId: A_SOURCE, targetAccountId: A_TARGET, amountCents: 100, date: PAST })
      .expect(201);

    const inserts = statements.filter(isInsertIntoTransactions);
    expect(inserts).toHaveLength(1);

    const selects = statements.filter(isSelectFromTransactions);
    expect(selects).toHaveLength(1);
    expect(selects[0]).toMatch(/group\s+by/i);
  });

  it('whenRecalcSourceIsInspected_thenSingleQueryWithInArrayAndNoLoop', () => {
    const source = readFileSync(SERVICE, 'utf8');
    const start = source.indexOf('export async function recalcAccountBalances');
    expect(start, 'helper compartilhado de recalc').toBeGreaterThanOrEqual(0);
    const recalc = source.slice(start, source.indexOf('@Injectable()', start));
    expect(recalc).toMatch(/\.select\(/);
    expect(recalc).toMatch(/inArray\(transactions\.accountId/);
    expect(recalc).not.toMatch(/for\s*\(\s*const\s+id\s+of[\s\S]*?\.select\(/);
  });
});
