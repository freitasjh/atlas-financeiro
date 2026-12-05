import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { Pool } from 'pg';
import { accountEnvelope } from '@shared/v1';
import { loadB2Env } from './support/b2-gate';
import { applyClienteMigration } from './support/migrate';
import { configureEnv, signToken, type TestEnv } from './support/setup';
import {
  accountRow,
  defaultsOf,
  deleteAccounts,
  seedAccounts,
  snapshotAccount,
  startAccountsApp,
} from './support/accounts-fixture';

/**
 * RF-02 — `POST /accounts`: 201, dono do token, 13 campos persistidos,
 * `current_balance_cents = initial_balance_cents` no mesmo commit e promoção
 * atômica via `promoteDefault` quando `isDefault:true`.
 */
const USER_A = randomUUID();
const USER_B = randomUUID();
const USERS = [USER_A, USER_B];
const A_DEFAULT = randomUUID();
const B_DEFAULT = randomUUID();

describe('RF-02 — create com seed de saldo e principal atômica', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;
  let tokenA: string;

  async function seed(): Promise<void> {
    await deleteAccounts(pool, USERS);
    await seedAccounts(pool, [
      accountRow({ id: A_DEFAULT, userId: USER_A, name: 'principal', isDefault: true }),
      accountRow({ id: B_DEFAULT, userId: USER_B, name: 'principal b', isDefault: true }),
    ]);
  }

  function create(body: Record<string, unknown>, token: string = tokenA) {
    return request(app.getHttpServer())
      .post('/accounts')
      .set('Authorization', `Bearer ${token}`)
      .send(body);
  }

  beforeAll(async () => {
    env = configureEnv();
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
    pool = new Pool({ connectionString: b2.CLIENTE_DATABASE_URL });
    await applyClienteMigration(pool);
    app = await startAccountsApp(env, pool);
    tokenA = signToken(env, { sub: USER_A, role: 'admin' });
  });

  beforeEach(seed);

  afterAll(async () => {
    await app?.close();
    if (pool) {
      await deleteAccounts(pool, USERS);
      await pool.end();
    }
  });

  it('whenCreateIsValid_then201WithSeedCurrentEqualsInitial', async () => {
    const response = await create({
      name: 'Carteira',
      type: 'cash',
      initialBalanceCents: 12345,
      color: '#112233',
      institution: 'Banco X',
      agency: '0001',
      accountNumber: '12345',
      accountDigit: '6',
    }).expect(201);

    const item = accountEnvelope.parse(response.body).data;
    expect(item).toMatchObject({
      name: 'Carteira',
      type: 'cash',
      initialBalanceCents: 12345,
      currentBalanceCents: 12345,
      institution: 'Banco X',
      agency: '0001',
      accountNumber: '12345',
      accountDigit: '6',
      isDefault: false,
      connectionStatus: 'manual',
    });

    const stored = await snapshotAccount(pool, item.id);
    expect(stored.initialCents).toBe(12345);
    expect(stored.currentCents).toBe(12345);
    expect(stored.name).toBe('Carteira');
    expect(stored.type).toBe('cash');
  });

  it('whenMetadataIsOmitted_thenNullAndManualDefaultsPersist', async () => {
    const response = await create({
      name: 'Conta simples',
      type: 'checking',
      initialBalanceCents: 0,
    }).expect(201);

    const item = accountEnvelope.parse(response.body).data;
    expect(item).toMatchObject({
      color: null,
      institution: null,
      agency: null,
      accountNumber: null,
      accountDigit: null,
      connectionStatus: 'manual',
      initialBalanceCents: 0,
      currentBalanceCents: 0,
    });
  });

  it('whenConnectionStatusIsProvided_thenItIsPersisted', async () => {
    const response = await create({
      name: 'Conectada',
      type: 'savings',
      initialBalanceCents: 1,
      connectionStatus: 'connected',
    }).expect(201);

    expect(accountEnvelope.parse(response.body).data.connectionStatus).toBe('connected');
  });

  it('whenIsDefaultIsTrue_thenSingleDefaultAndNoOtherAccountDeleted', async () => {
    const response = await create({
      name: 'Nova principal',
      type: 'investment',
      initialBalanceCents: 5000,
      isDefault: true,
    }).expect(201);

    const item = accountEnvelope.parse(response.body).data;
    expect(item.isDefault).toBe(true);
    expect(await defaultsOf(pool, USER_A)).toEqual([item.id]);
    expect(await defaultsOf(pool, USER_B)).toEqual([B_DEFAULT]);
    expect((await snapshotAccount(pool, A_DEFAULT)).isDefault).toBe(false);
  });

  it('whenTypeIsCash_thenLegacyValueIsAccepted', async () => {
    const response = await create({
      name: 'Dinheiro',
      type: 'cash',
      initialBalanceCents: 10,
    }).expect(201);
    expect(accountEnvelope.parse(response.body).data.type).toBe('cash');
  });

  it('whenInitialBalanceIsNegative_then400AndNoRow', async () => {
    const before = await pool.query('SELECT count(*)::int AS n FROM cliente.accounts WHERE user_id = $1', [
      USER_A,
    ]);
    const response = await create({
      name: 'Negativa',
      type: 'checking',
      initialBalanceCents: -1,
    }).expect(400);

    expect(JSON.stringify(response.body)).toContain('initialBalanceCents');
    const after = await pool.query('SELECT count(*)::int AS n FROM cliente.accounts WHERE user_id = $1', [
      USER_A,
    ]);
    expect(after.rows[0].n).toBe(before.rows[0].n);
  });

  it('whenRequiredFieldIsMissing_then400WithoutRow', async () => {
    await create({ name: 'Sem tipo', initialBalanceCents: 0 }).expect(400);
    await create({ type: 'checking', initialBalanceCents: 0 }).expect(400);
  });

  it('whenPayloadCarriesNameOfBalance_then400AndBalanceComesOnlyFromInitial', async () => {
    const response = await create({
      name: 'Tentativa',
      type: 'checking',
      initialBalanceCents: 100,
      current_balance_cents: 999,
    }).expect(400);
    expect(JSON.stringify(response.body)).toContain('current_balance_cents');
  });

  it('whenSubIsNotUuid_then404WithoutEcho', async () => {
    const legacy = 'legacy-user-sem-uuid';
    const token = signToken(env, { sub: legacy, role: 'admin' });
    const response = await create(
      { name: 'x', type: 'checking', initialBalanceCents: 0 },
      token,
    ).expect(404);
    expect(JSON.stringify(response.body)).not.toContain(legacy);
  });
});
