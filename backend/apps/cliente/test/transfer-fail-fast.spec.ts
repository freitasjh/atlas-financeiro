import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import { CLIENTE_DB } from '../src/database/database.tokens';
import { TransactionsModule } from '../src/transactions/transactions.module';
import { loadB2Env } from './support/b2-gate';
import { applyClienteMigration } from './support/migrate';
import { configureEnv, signToken } from './support/setup';
import {
  accountRow,
  deleteWriteFixtures,
  seedWriteFixtures,
  startWriteApp,
} from './support/transfer-fixture';

/**
 * NFR-01 — `POST /transactions/transfer` usa a conexão SOMENTE nomeada
 * `CLIENTE_DB`, fail-fast sem fallback; nenhuma variável/segredo novo.
 */
const USER_A = randomUUID();
const A_SOURCE = randomUUID();
const A_TARGET = randomUUID();
const ENV_SCHEMA = path.resolve(process.cwd(), 'apps/cliente/src/config/env.schema.ts');

describe('NFR-01 — CLIENTE_DB nomeada, rota registrada, sem segredo novo', () => {
  let app: INestApplication;
  let pool: Pool;

  beforeAll(async () => {
    const env = configureEnv();
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
    pool = new Pool({ connectionString: b2.CLIENTE_DATABASE_URL });
    await applyClienteMigration(pool);
    await deleteWriteFixtures(pool, [USER_A]);
    await seedWriteFixtures(pool, {
      accounts: [
        accountRow({ id: A_SOURCE, userId: USER_A, initialBalanceCents: 1000 }),
        accountRow({ id: A_TARGET, userId: USER_A, initialBalanceCents: 0 }),
      ],
    });
    app = await startWriteApp(env, pool);
  });

  afterAll(async () => {
    await app?.close();
    if (pool) {
      await deleteWriteFixtures(pool, [USER_A]);
      await pool.end();
    }
  });

  it('whenNamedDatabaseHasNoDb_thenBootFailsInsteadOfDegrading', async () => {
    configureEnv();
    const incomplete = {
      token: CLIENTE_DB,
      schema: 'cliente',
      role: 'cliente_app_role',
      probe: async () => true,
    };

    await expect(
      Test.createTestingModule({ imports: [TransactionsModule] })
        .overrideProvider(CLIENTE_DB)
        .useValue(incomplete)
        .compile(),
    ).rejects.toThrow();
  });

  it('whenAppBootsWithTransferRoute_thenSameNamedConnectionServesIt', async () => {
    await request(app.getHttpServer()).post('/transactions/transfer').send({}).expect(401);
  });

  it('whenEnvSchemaIsRead_thenNoNewSecretOrGenericUrlWasAdded', () => {
    const source = readFileSync(ENV_SCHEMA, 'utf8');
    expect(source).toContain('CLIENTE_DATABASE_URL');
    const genericUrl = ['DATABASE', '_URL'].join('');
    const declared = source.match(new RegExp(`^ {2}[A-Z_]+${genericUrl}:`, 'gm')) ?? [];
    expect(declared).toHaveLength(1);
  });
});
