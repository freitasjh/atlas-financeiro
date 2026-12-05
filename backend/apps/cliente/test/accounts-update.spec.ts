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
  deleteAccounts,
  seedAccounts,
  snapshotAccount,
  startAccountsApp,
} from './support/accounts-fixture';

/**
 * RF-03 — `PATCH /accounts/:id`: só metadados do dono, lock de linha, saldo
 * nunca lido/escrito, 404 fixo para ausente/estrangeira e 400 nomeando campos
 * proibidos. Divergência deliberada do legado (que recalcula e aborta).
 */
const USER_A = randomUUID();
const USER_B = randomUUID();
const USERS = [USER_A, USER_B];
const A_ACCOUNT = randomUUID();
const B_ACCOUNT = randomUUID();

describe('RF-03 — update só de metadados, sem saldo e com 404 fixo', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;
  let tokenA: string;

  async function seed(): Promise<void> {
    await deleteAccounts(pool, USERS);
    await seedAccounts(pool, [
      accountRow({
        id: A_ACCOUNT,
        userId: USER_A,
        name: 'antes',
        type: 'checking',
        initialBalanceCents: 12345,
        currentBalanceCents: 12345,
        institution: 'Banco Antigo',
      }),
      accountRow({ id: B_ACCOUNT, userId: USER_B, name: 'de b' }),
    ]);
  }

  function update(id: string, body: Record<string, unknown>, token: string = tokenA) {
    return request(app.getHttpServer())
      .patch(`/accounts/${id}`)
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

  it('whenMetadataIsPatched_then200WithNewValuesAndSameBalance', async () => {
    const response = await update(A_ACCOUNT, {
      name: 'depois',
      type: 'savings',
      institution: 'Banco Novo',
      color: '#ff0000',
    }).expect(200);

    const item = accountEnvelope.parse(response.body).data;
    expect(item).toMatchObject({
      id: A_ACCOUNT,
      name: 'depois',
      type: 'savings',
      institution: 'Banco Novo',
      color: '#ff0000',
      initialBalanceCents: 12345,
      currentBalanceCents: 12345,
    });
    const stored = await snapshotAccount(pool, A_ACCOUNT);
    expect(stored.currentCents).toBe(12345);
    expect(stored.initialCents).toBe(12345);
  });

  it('whenColorIsNull_thenFieldIsCleared', async () => {
    const response = await update(A_ACCOUNT, { color: null }).expect(200);
    expect(accountEnvelope.parse(response.body).data.color).toBeNull();
    expect((await snapshotAccount(pool, A_ACCOUNT)).color).toBeNull();
  });

  it('whenForbiddenFieldIsSent_then400NamingItAndNothingChanges', async () => {
    const forbidden: Record<string, unknown> = {
      initialBalanceCents: 1,
      initial_balance_cents: 1,
      currentBalanceCents: 1,
      current_balance_cents: 1,
      isDefault: true,
      connectionStatus: 'manual',
      user_id: USER_B,
      userId: USER_B,
      tenant_id: 'tenant',
      tenantId: 'tenant',
    };
    for (const [key, value] of Object.entries(forbidden)) {
      const response = await update(A_ACCOUNT, { [key]: value }).expect(400);
      expect(response.body, key).toMatchObject({ version: 'v1', field: key });
    }
    const stored = await snapshotAccount(pool, A_ACCOUNT);
    expect(stored.name).toBe('antes');
    expect(stored.isDefault).toBe(false);
  });

  it('whenBodyIsEmpty_then400FieldBody', async () => {
    const response = await update(A_ACCOUNT, {}).expect(400);
    expect(response.body).toMatchObject({ version: 'v1', field: 'body' });
  });

  it('whenAccountIsForeign_then404WithoutPiiAndUnchanged', async () => {
    const response = await update(B_ACCOUNT, { name: 'invasao' }).expect(404);

    const serialized = JSON.stringify(response.body);
    expect(serialized).toContain('account-not-found');
    expect(serialized).not.toContain(B_ACCOUNT);
    expect(serialized).not.toContain(USER_B);
    expect((await snapshotAccount(pool, B_ACCOUNT)).name).toBe('de b');
  });

  it('whenAccountIsAbsent_then404', async () => {
    const response = await update(randomUUID(), { name: 'x' }).expect(404);
    expect(JSON.stringify(response.body)).toContain('account-not-found');
  });

  it('whenIdIsNotUuid_then404WithoutEcho', async () => {
    const response = await update('legacy-id', { name: 'x' }).expect(404);
    expect(JSON.stringify(response.body)).toContain('account-not-found');
    expect(JSON.stringify(response.body)).not.toContain('legacy-id');
  });

  it('whenTokenIsMissing_then401', async () => {
    await request(app.getHttpServer())
      .patch(`/accounts/${A_ACCOUNT}`)
      .send({ name: 'x' })
      .expect(401);
  });
});
