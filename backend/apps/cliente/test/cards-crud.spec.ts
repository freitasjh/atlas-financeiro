import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { Pool } from 'pg';
import { loadB2Env } from './support/b2-gate';
import { applyCardsMigration, applyClienteMigration } from './support/migrate';
import { configureEnv, signToken, type TestEnv } from './support/setup';
import {
  cardRow,
  deleteCardsData,
  invoiceRow,
  seedAccount,
  seedCardTransactions,
  seedCards,
  seedInvoices,
  startCardsApp,
  transactionRow,
} from './support/cards-fixture';

/** RF-01/RF-02 — CRUD de cartões e promoção de principal em uma transação. */
const USER_A = randomUUID();
const USER_B = randomUUID();
const USERS = [USER_A, USER_B];
const ACCOUNT_A = randomUUID();
const ACCOUNT_B = randomUUID();
const CARD_A1 = randomUUID();
const CARD_A2 = randomUUID();
const CARD_B = randomUUID();

describe('RF-01/RF-02 — cartões no Nest', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;
  let tokenA: string;
  let tokenB: string;

  function auth(token = tokenA) {
    return (req: request.Test) => req.set('Authorization', `Bearer ${token}`);
  }

  async function seed(): Promise<void> {
    await deleteCardsData(pool, USERS);
    await seedAccount(pool, ACCOUNT_A, USER_A, 100000);
    await seedAccount(pool, ACCOUNT_B, USER_B, 100000);
    await seedCards(pool, [
      cardRow({ id: CARD_A1, userId: USER_A, accountId: ACCOUNT_A, name: 'A1', isDefault: true }),
      cardRow({ id: CARD_A2, userId: USER_A, accountId: ACCOUNT_A, name: 'A2' }),
      cardRow({ id: CARD_B, userId: USER_B, accountId: ACCOUNT_B, name: 'B', isDefault: true }),
    ]);
  }

  beforeAll(async () => {
    env = configureEnv();
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
    pool = new Pool({ connectionString: b2.CLIENTE_DATABASE_URL });
    await applyClienteMigration(pool);
    await applyCardsMigration(pool);
    app = await startCardsApp(env, pool);
    tokenA = signToken(env, { sub: USER_A, role: 'admin' });
    tokenB = signToken(env, { sub: USER_B, role: 'admin' });
  });

  beforeEach(seed);

  afterAll(async () => {
    await app?.close();
    if (pool) {
      await deleteCardsData(pool, USERS);
      await pool.end();
    }
  });

  it('whenAuthenticated_thenListReturnsOnlyOwnCards', async () => {
    const response = await auth()(
      request(app.getHttpServer()).get('/credit-cards'),
    ).expect(200);
    expect(response.body.version).toBe('v1');
    expect(response.body.data.map((card: { id: string }) => card.id).sort()).toEqual(
      [CARD_A1, CARD_A2].sort(),
    );
    expect(JSON.stringify(response.body)).not.toContain(CARD_B);
  });

  it('whenWithoutToken_then401', async () => {
    await request(app.getHttpServer()).get('/credit-cards').expect(401);
  });

  it('whenSubIsNotUuid_then404WithoutEcho', async () => {
    const legacy = 'legacy-sem-uuid';
    const response = await auth(signToken(env, { sub: legacy, role: 'admin' }))(
      request(app.getHttpServer()).get('/credit-cards'),
    ).expect(404);
    expect(JSON.stringify(response.body)).not.toContain(legacy);
  });

  it('whenCardIsCreated_then201WithOwnerFromToken', async () => {
    const response = await auth()(
      request(app.getHttpServer())
        .post('/credit-cards')
        .send({
          accountId: ACCOUNT_A,
          name: 'Novo',
          limitCents: 25000,
          closingDay: 5,
          dueDay: 12,
          last4: '1234',
          theme: 'violet',
        }),
    ).expect(201);
    expect(response.body.data).toMatchObject({
      name: 'Novo',
      accountId: ACCOUNT_A,
      limitCents: 25000,
      closingDay: 5,
      dueDay: 12,
      last4: '1234',
      theme: 'violet',
      isDefault: false,
    });

    const stored = await pool.query<{ user_id: string }>(
      'SELECT user_id FROM cliente.credit_cards WHERE id = $1',
      [response.body.data.id],
    );
    expect(stored.rows[0]?.user_id).toBe(USER_A);
  });

  it('whenPayloadCarriesOwnerOrMoney_then400AndNamesField', async () => {
    const response = await auth()(
      request(app.getHttpServer())
        .post('/credit-cards')
        .send({
          accountId: ACCOUNT_A,
          name: 'X',
          limitCents: 1,
          closingDay: 1,
          dueDay: 1,
          user_id: USER_B,
        }),
    ).expect(400);
    expect(JSON.stringify(response.body)).toContain('user_id');
  });

  it('whenExtraFieldCarriesSensitiveValue_then400NamesFieldWithoutEchoingValue', async () => {
    const sensitive = 'sk_test_valor_sensivel_ABC123';
    const response = await auth()(
      request(app.getHttpServer())
        .post('/credit-cards')
        .send({
          accountId: ACCOUNT_A,
          name: 'X',
          limitCents: 1,
          closingDay: 1,
          dueDay: 1,
          user_id: sensitive,
        }),
    ).expect(400);

    expect(response.body).toEqual({ version: 'v1', field: 'user_id', message: 'campo inválido' });
    const body = JSON.stringify(response.body);
    expect(body).not.toContain(sensitive);
    expect(body).not.toContain('Unrecognized');
    expect(body).not.toContain('Invalid UUID');
  });

  it('whenPatchUsesForeignCard_then404AndNoCrossOwnerWrite', async () => {
    await auth()(
      request(app.getHttpServer())
        .patch(`/credit-cards/${CARD_B}`)
        .send({ name: 'invadido' }),
    ).expect(404);
    const stored = await pool.query<{ name: string }>(
      'SELECT name FROM cliente.credit_cards WHERE id = $1',
      [CARD_B],
    );
    expect(stored.rows[0]?.name).toBe('B');
  });

  it('whenSetDefault_thenPreviousIsClearedAndOtherOwnerUntouched', async () => {
    await auth()(
      request(app.getHttpServer()).post('/credit-cards/set-default').send({ cardId: CARD_A2 }),
    ).expect(204);

    const rows = await pool.query<{ id: string; is_default: boolean }>(
      'SELECT id, is_default FROM cliente.credit_cards WHERE user_id = ANY($1::uuid[]) ORDER BY id',
      [USERS],
    );
    const byId = new Map(rows.rows.map((row) => [row.id, row.is_default]));
    expect(byId.get(CARD_A2)).toBe(true);
    expect(byId.get(CARD_A1)).toBe(false);
    expect(byId.get(CARD_B)).toBe(true);
  });

  it('whenSetDefaultTargetsForeignCard_then404NamedWithoutId', async () => {
    const response = await auth()(
      request(app.getHttpServer()).post('/credit-cards/set-default').send({ cardId: CARD_B }),
    ).expect(404);
    expect(response.body).toEqual({ version: 'v1', error: 'card-not-found' });
  });

  it('whenCardHasHistory_then409NamedAndNoDeletion', async () => {
    const invoiceId = randomUUID();
    await seedInvoices(pool, [
      invoiceRow({ id: invoiceId, userId: USER_A, creditCardId: CARD_A1 }),
    ]);
    await seedCardTransactions(pool, [
      transactionRow({
        userId: USER_A,
        accountId: ACCOUNT_A,
        invoiceId,
        amountCents: 100,
        date: '2026-12-01',
      }),
    ]);

    const response = await auth()(
      request(app.getHttpServer()).delete(`/credit-cards/${CARD_A1}`),
    ).expect(409);
    expect(response.body).toEqual({ version: 'v1', error: 'card-has-history' });
    const exists = await pool.query('SELECT 1 FROM cliente.credit_cards WHERE id = $1', [CARD_A1]);
    expect(exists.rowCount).toBe(1);
  });

  it('whenDeleteHasNoHistory_then204', async () => {
    await auth()(request(app.getHttpServer()).delete(`/credit-cards/${CARD_A2}`)).expect(204);
    const exists = await pool.query('SELECT 1 FROM cliente.credit_cards WHERE id = $1', [CARD_A2]);
    expect(exists.rowCount).toBe(0);
  });
});
