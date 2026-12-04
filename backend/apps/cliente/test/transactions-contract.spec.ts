import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { Pool } from 'pg';
import { transactionListEnvelope, transactionUsageEnvelope } from '@shared/v1';
import { AppModule } from '../src/app.module';
import { SESSION_STORE, createInMemorySessionStore } from '../src/auth/session-store';
import { CLIENTE_DB } from '../src/database/database.tokens';
import { loadB2Env } from './support/b2-gate';
import { applyClienteMigration } from './support/migrate';
import { namedDbFor } from './support/c2-role';
import { configureEnv, createTestApp, signToken, type TestEnv } from './support/setup';
import {
  deleteTransactionsByUsers,
  seedTransactions,
  transactionRow,
} from './support/transactions-fixture';

/**
 * RF-04 — a borda fala o contrato v1 ADITIVO: respostas parseiam os envelopes
 * `strictObject` e campo desconhecido na query vira 400 com `field` nomeado.
 */
const USER_A = randomUUID();

describe('transactions contrato HTTP — RF-04', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;
  let token: string;

  beforeAll(async () => {
    env = configureEnv();
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
    pool = new Pool({ connectionString: b2.CLIENTE_DATABASE_URL });
    await applyClienteMigration(pool);
    await deleteTransactionsByUsers(pool, [USER_A]);
    await seedTransactions(pool, [
      transactionRow({
        userId: USER_A,
        accountId: randomUUID(),
        categoryId: randomUUID(),
        amountCents: 1500,
        description: 'Contrato',
        date: '2026-06-01',
      }),
    ]);
    app = await createTestApp(AppModule, CLIENTE_DB, namedDbFor(pool), [
      { token: SESSION_STORE, value: createInMemorySessionStore() },
    ]);
    token = signToken(env, { sub: USER_A, role: 'admin' });
  });

  afterAll(async () => {
    await app?.close();
    if (pool) {
      await deleteTransactionsByUsers(pool, [USER_A]);
      await pool.end();
    }
  });

  it('whenListing_thenBodyParsesTransactionListEnvelope', async () => {
    const response = await request(app.getHttpServer())
      .get('/transactions')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const parsed = transactionListEnvelope.parse(response.body);
    expect(parsed.data.items).toHaveLength(1);
    expect(parsed.data.items[0]?.status).toBe('posted');
  });

  it('whenReadingUsage_thenBodyParsesTransactionUsageEnvelope', async () => {
    const response = await request(app.getHttpServer())
      .get(`/transactions/usage?categoryIds=${randomUUID()}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const parsed = transactionUsageEnvelope.parse(response.body);
    expect(parsed.data.usage).toHaveLength(1);
  });

  it('whenUnknownFieldIsSent_then400NamesItAndDoesNotLeakOwner', async () => {
    const response = await request(app.getHttpServer())
      .get('/transactions?tenant_id=abc')
      .set('Authorization', `Bearer ${token}`)
      .expect(400);

    expect(response.body).toMatchObject({ version: 'v1', field: 'tenant_id' });
    expect(JSON.stringify(response.body)).not.toContain(USER_A);
  });

  it('whenMalformedDateIsSent_then400NamesFrom', async () => {
    const response = await request(app.getHttpServer())
      .get('/transactions?from=31-12-2026')
      .set('Authorization', `Bearer ${token}`)
      .expect(400);

    expect(response.body).toMatchObject({ version: 'v1', field: 'from' });
  });
});
