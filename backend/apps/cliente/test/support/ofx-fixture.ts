import { readFileSync } from 'node:fs';
import path from 'node:path';
import { StandardSchemaValidationPipe, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ExpressAdapter } from '@nestjs/platform-express';
import { Pool } from 'pg';
import { AppModule } from '../../src/app.module';
import { SESSION_STORE, createInMemorySessionStore } from '../../src/auth/session-store';
import { CLIENTE_DB } from '../../src/database/database.tokens';
import { installOfxBodyLimit } from '../../src/ofx/ofx-payload-limit';
import { loadB2Env } from './b2-gate';
import { namedDbFor } from './c2-role';
import {
  applyCardsMigration,
  applyClienteMigration,
  applyGuardedSql,
  stripOuterTransaction,
  withClienteMigrationLock,
} from './migrate';
import type { TestEnv } from './setup';

/**
 * Banco REAL isolado da fatia OFX: a `009` acrescenta colunas em
 * `cliente.transactions`; aplicá-la no banco compartilhado quebraria as
 * asserções ponto-no-tempo de `transactions-migration.spec.ts`. Por isso as
 * suítes OFX usam um database próprio, criado uma vez sob advisory lock.
 */
export const OFX_TEST_DATABASE = 'cliente_ofx_test';
export const CLIENTE_OFX_MIGRATION_NAME = '009_cliente_ofx.sql';
const OFX_DB_LOCK_KEY = 881234569;

export async function applyOfxMigration(pool: Pool): Promise<void> {
  const sql = stripOuterTransaction(
    readFileSync(path.resolve(process.cwd(), 'migrations/009_cliente_ofx.sql'), 'utf8'),
  );
  await applyGuardedSql(pool, CLIENTE_OFX_MIGRATION_NAME, sql);
}

export async function ofxTestPool(): Promise<Pool> {
  const b2 = loadB2Env();
  const dsn = b2.CLIENTE_DATABASE_URL;
  if (!dsn) throw new Error('CLIENTE_DATABASE_URL ausente (B2)');

  const adminUrl = new URL(dsn);
  adminUrl.pathname = '/postgres';
  const admin = new Pool({ connectionString: adminUrl.toString() });
  try {
    await withClienteMigrationLock(admin, async (client) => {
      await client.query('SELECT pg_advisory_lock($1)', [OFX_DB_LOCK_KEY]);
      try {
        const found = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [
          OFX_TEST_DATABASE,
        ]);
        if (!found.rowCount) await client.query(`CREATE DATABASE ${OFX_TEST_DATABASE}`);
      } finally {
        await client.query('SELECT pg_advisory_unlock($1)', [OFX_DB_LOCK_KEY]);
      }
    });
  } finally {
    await admin.end();
  }

  const url = new URL(dsn);
  url.pathname = `/${OFX_TEST_DATABASE}`;
  const pool = new Pool({ connectionString: url.toString(), max: 8 });
  await applyClienteMigration(pool);
  // `008` já está aplicada em produção; o insert usa `invoice_id`/`installment_number`.
  await applyCardsMigration(pool);
  await applyOfxMigration(pool);
  return pool;
}

export async function startOfxApp(env: TestEnv, pool: Pool): Promise<INestApplication> {
  // Mesmo parser do bootstrap real: o teste cobre o caminho de produção do G1.
  const adapter = new ExpressAdapter();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(CLIENTE_DB)
    .useValue(namedDbFor(pool))
    .overrideProvider(SESSION_STORE)
    .useValue(createInMemorySessionStore())
    .compile();
  const app = moduleRef.createNestApplication(adapter, { bodyParser: false });
  // Mesma ordem do bootstrap: CORS antes do parser/limite.
  app.enableCors({ origin: true, credentials: false });
  installOfxBodyLimit(adapter);
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  await app.init();
  return app;
}

export async function seedOfxFixtures(
  pool: Pool,
  fixtures: ReadonlyArray<{ userId: string; accountId: string; categoryId: string; cents?: number }>,
): Promise<void> {
  for (const fixture of fixtures) {
    await pool.query(
      `INSERT INTO cliente.accounts
         (id, user_id, is_default, initial_balance_cents, current_balance_cents)
       VALUES ($1, $2, false, $3, $3)`,
      [fixture.accountId, fixture.userId, fixture.cents ?? 10000],
    );
    await pool.query(
      `INSERT INTO cliente.categories (id, user_id, name, type) VALUES ($1, $2, 'ofx', 'expense')`,
      [fixture.categoryId, fixture.userId],
    );
  }
}

export async function cleanupOfxFixtures(pool: Pool, userIds: readonly string[]): Promise<void> {
  await pool.query('DELETE FROM cliente.transactions WHERE user_id = ANY($1::uuid[])', [userIds]);
  await pool.query('DELETE FROM cliente.categories WHERE user_id = ANY($1::uuid[])', [userIds]);
  await pool.query('DELETE FROM cliente.accounts WHERE user_id = ANY($1::uuid[])', [userIds]);
}

export function ofxRow(
  hash: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    date: '2020-01-02',
    description: 'mercado',
    amount_cents: 100,
    type: 'expense',
    category_id: null,
    fitid: 'FITID-1',
    dedup_hash: hash,
    ...overrides,
  };
}
