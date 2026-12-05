import { randomUUID } from 'node:crypto';
import { readFileSync as readFile } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { Pool } from 'pg';
import { loadB2Env } from './support/b2-gate';
import { applyCardsMigration, applyClienteMigration } from './support/migrate';
import { configureEnv, signToken, type TestEnv } from './support/setup';
import { createC2TestRole, dropC2TestRole } from './support/c2-role';
import {
  cardRow,
  deleteCardsData,
  invoiceRow,
  seedAccount,
  seedCards,
  seedInvoices,
  startCardsApp,
} from './support/cards-fixture';

/** NFR-02 — dono de `Principal.sub`, GUC por transação e golden R1 BLOQUEADO. */
const USER_A = randomUUID();
const USER_B = randomUUID();
const USERS = [USER_A, USER_B];
const ACCOUNT_A = randomUUID();
const CARD_A = randomUUID();
const CARD_B = randomUUID();
const INVOICE_A = randomUUID();

describe('NFR-02 — isolamento local e linguagem de evidência', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;
  let dsn: string;
  let tokenA: string;

  beforeAll(async () => {
    env = configureEnv();
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
    dsn = b2.CLIENTE_DATABASE_URL!;
    pool = new Pool({ connectionString: dsn });
    await applyClienteMigration(pool);
    await applyCardsMigration(pool);
    await seedAccount(pool, ACCOUNT_A, USER_A, 1000);
    await seedAccount(pool, randomUUID(), USER_B, 1000);
    await seedCards(pool, [
      cardRow({ id: CARD_A, userId: USER_A, accountId: ACCOUNT_A }),
      cardRow({ id: CARD_B, userId: USER_B, accountId: randomUUID() }),
    ]);
    await seedInvoices(pool, [invoiceRow({ id: INVOICE_A, userId: USER_A, creditCardId: CARD_A })]);
    app = await startCardsApp(env, pool);
    tokenA = signToken(env, { sub: USER_A, role: 'admin' });
  });

  afterAll(async () => {
    await app?.close();
    if (pool) {
      await deleteCardsData(pool, USERS);
      await pool.end();
    }
  });

  it('whenOwnerAReadsCardsAndInvoices_thenNoRowOfOwnerBAppears', async () => {
    const cards = await request(app.getHttpServer())
      .get('/credit-cards')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    const invoices = await request(app.getHttpServer())
      .get('/invoices')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    const body = JSON.stringify(cards.body) + JSON.stringify(invoices.body);
    expect(body).toContain(CARD_A);
    expect(body).toContain(INVOICE_A);
    expect(body).not.toContain(CARD_B);
    expect(body).not.toContain(USER_B);
  });

  it('whenForeignCardIsDeleted_then404FixedWithoutEcho', async () => {
    const response = await request(app.getHttpServer())
      .delete(`/credit-cards/${CARD_B}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(404);
    expect(JSON.stringify(response.body)).not.toContain(CARD_B);
  });

  it('whenC2RoleReads_thenGucScopesRowsToTheTransactionOwner', async () => {
    const role = await createC2TestRole(pool, dsn);
    const isolated = new Pool({ connectionString: role.connectionString });
    try {
      const client = await isolated.connect();
      try {
        await client.query('BEGIN');
        await client.query("SELECT set_config('app.cliente_sub', $1, true)", [USER_A]);
        const cards = await client.query<{ id: string }>('SELECT id FROM cliente.credit_cards');
        expect(cards.rows.map((row) => row.id)).toEqual([CARD_A]);
        const invoices = await client.query<{ id: string }>('SELECT id FROM cliente.invoices');
        expect(invoices.rows.map((row) => row.id)).toEqual([INVOICE_A]);
        await client.query('ROLLBACK');
      } finally {
        client.release();
      }
    } finally {
      await isolated.end();
      await dropC2TestRole(pool, role.roleName);
    }
  });

  it('whenSourceIsScanned_thenNoSupabaseSideOwnerOrLegacyRpcFlag', () => {
    const dir = path.resolve(process.cwd(), 'apps/cliente/src/cards');
    for (const file of [
      'cards.module.ts',
      'cards.controller.ts',
      'cards.service.ts',
      'cards.schema.ts',
      'cards.formulas.ts',
      'cards-error.filter.ts',
    ]) {
      const source = readFile(path.join(dir, file), 'utf8');
      expect(source, file).not.toMatch(/auth\.uid\(\)/);
      expect(source, file).not.toMatch(/@supabase|supabase\.from/);
      expect(source, file).not.toMatch(/app\.invoice_rpc/);
      expect(source, file).not.toMatch(/\btenant_id\b/);
    }
    const service = readFile(path.join(dir, 'cards.service.ts'), 'utf8');
    expect(service).toContain("set_config('app.cliente_sub'");
  });

  it('whenGoldenR1HasNoFixture_thenArtifactIsBlockedWithoutBaseline', () => {
    const target = path.resolve(process.cwd(), 'apps/cliente/test/golden/cards-r1.status.json');
    const artifact = JSON.parse(readFile(target, 'utf8')) as {
      rf01?: { status?: string };
      divergencia_cents?: number;
    };
    expect(artifact.rf01?.status).toBe('BLOQUEADO');
    expect(artifact.divergencia_cents).toBeUndefined();
    expect(JSON.stringify(artifact)).not.toMatch(/\bdivergência\s*0\b/i);
  });
});
