import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { Pool } from 'pg';
import {
  accountConnectionStatusSchema,
  accountEnvelope,
  accountItem,
  accountListEnvelope,
  accountTypeSchema,
  accountWriteConflictEnvelope,
  createAccountRequest,
  fieldErrorEnvelopeSchema,
  updateAccountRequest,
} from '@shared/v1';
import { loadB2Env } from './support/b2-gate';
import { applyClienteMigration } from './support/migrate';
import { configureEnv, signToken, type TestEnv } from './support/setup';
import {
  accountRow,
  deleteAccounts,
  seedAccounts,
  startAccountsApp,
} from './support/accounts-fixture';

/**
 * RF-06 — contrato `v1` aditivo/`strictObject`, dono do token e envelopes de
 * erro. Nenhum schema existente é editado; campo proibido ⇒ 400 nomeando.
 */
const USER_A = randomUUID();
const USER_B = randomUUID();
const ACCOUNT_ID = '00000000-0000-4000-8000-000000000001';

const VALID_CREATE = {
  name: 'Conta corrente',
  type: 'checking',
  initialBalanceCents: 12345,
} as const;

describe('RF-06 — contrato de accounts (schema + HTTP)', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;
  let tokenA: string;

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
    await deleteAccounts(pool, [USER_A, USER_B]);
    await seedAccounts(pool, [
      accountRow({ id: ACCOUNT_ID, userId: USER_A, name: 'existente' }),
    ]);
    app = await startAccountsApp(env, pool);
    tokenA = signToken(env, { sub: USER_A, role: 'admin' });
  });

  afterAll(async () => {
    await app?.close();
    if (pool) {
      await deleteAccounts(pool, [USER_A, USER_B]);
      await pool.end();
    }
  });

  it('whenEnumsAreInspected_thenLegacySixTypesAndFourStatuses', () => {
    expect(accountTypeSchema.options).toEqual([
      'checking',
      'savings',
      'cash',
      'investment',
      'wallet',
      'physical_cash',
    ]);
    expect(accountConnectionStatusSchema.options).toEqual([
      'connected',
      'syncing',
      'error',
      'manual',
    ]);
  });

  it('whenAccountItemIsBuilt_thenHasTwelveFieldsWithoutOwner', () => {
    const item = accountItem.parse({
      id: ACCOUNT_ID,
      name: 'Conta',
      type: 'cash',
      initialBalanceCents: 0,
      currentBalanceCents: 0,
      color: null,
      institution: null,
      agency: null,
      accountNumber: null,
      accountDigit: null,
      isDefault: false,
      connectionStatus: 'manual',
    });
    expect(Object.keys(item)).toHaveLength(12);
    expect(Object.keys(item)).not.toContain('userId');
    expect(accountEnvelope.parse({ version: 'v1', data: item }).data.id).toBe(ACCOUNT_ID);
    expect(accountListEnvelope.parse({ version: 'v1', data: [item] }).data).toHaveLength(1);
  });

  it('whenCreatePayloadCarriesForbiddenKeys_thenStrictObjectNamesEachOne', () => {
    const forbidden: Record<string, unknown> = {
      user_id: USER_A,
      userId: USER_A,
      tenant_id: 'tenant',
      tenantId: 'tenant',
      current_balance_cents: 1,
      currentBalanceCents: 1,
      id: ACCOUNT_ID,
    };
    for (const [key, value] of Object.entries(forbidden)) {
      const result = createAccountRequest.safeParse({ ...VALID_CREATE, [key]: value });
      expect(result.success, key).toBe(false);
      if (!result.success) expect(result.error.message, key).toContain(key);
    }
  });

  it('whenUpdatePayloadCarriesForbiddenKeys_thenStrictObjectNamesEachOne', () => {
    const forbidden: Record<string, unknown> = {
      initialBalanceCents: 1,
      initial_balance_cents: 1,
      currentBalanceCents: 1,
      current_balance_cents: 1,
      isDefault: true,
      connectionStatus: 'manual',
      user_id: USER_A,
      userId: USER_A,
      tenant_id: 'tenant',
      tenantId: 'tenant',
      id: ACCOUNT_ID,
    };
    for (const [key, value] of Object.entries(forbidden)) {
      const result = updateAccountRequest.safeParse({ [key]: value });
      expect(result.success, key).toBe(false);
      if (!result.success) expect(result.error.message, key).toContain(key);
    }
  });

  it('whenUpdateBodyIsEmpty_thenRejectsWithBodyPath', () => {
    const result = updateAccountRequest.safeParse({});
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.path.join('.') === 'body')).toBe(true);
      expect(result.error.message).toContain('body');
    }
  });

  it('whenConflictEnvelopeIsParsed_thenOnlyTheTwoLabelsAreAccepted', () => {
    for (const error of ['account-has-history', 'account-conflict'] as const) {
      expect(accountWriteConflictEnvelope.parse({ version: 'v1', error }).error).toBe(error);
    }
    expect(
      accountWriteConflictEnvelope.safeParse({ version: 'v1', error: 'other' }).success,
    ).toBe(false);
  });

  it('whenHttpCreateCarriesForbiddenKey_then400NamingFieldAndNoRow', async () => {
    for (const [key, value] of Object.entries({ user_id: USER_A, current_balance_cents: 1 })) {
      const response = await create({ ...VALID_CREATE, [key]: value }).expect(400);
      const parsed = fieldErrorEnvelopeSchema.parse(response.body);
      expect(parsed.field).toBe(key);
      expect(JSON.stringify(response.body)).not.toContain(USER_A);
    }
  });

  it('whenHttpPatchBodyIsEmpty_then400FieldBody', async () => {
    const response = await request(app.getHttpServer())
      .patch(`/accounts/${ACCOUNT_ID}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({})
      .expect(400);
    expect(fieldErrorEnvelopeSchema.parse(response.body).field).toBe('body');
  });

  it('whenHttpListHasUnknownQuery_then400FieldNamed', async () => {
    const response = await request(app.getHttpServer())
      .get('/accounts?sort=name')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(400);
    expect(fieldErrorEnvelopeSchema.parse(response.body).field).toBe('sort');
  });

  it('whenTokenIsMissing_then401OnEveryRoute', async () => {
    for (const call of [
      request(app.getHttpServer()).get('/accounts'),
      request(app.getHttpServer()).post('/accounts').send(VALID_CREATE),
      request(app.getHttpServer()).patch(`/accounts/${ACCOUNT_ID}`).send({ name: 'x' }),
      request(app.getHttpServer()).delete(`/accounts/${ACCOUNT_ID}`),
    ]) {
      await call.expect(401);
    }
  });

  it('whenSubIsNotUuid_then404WithoutEcho', async () => {
    const legacy = 'legacy-user-sem-uuid';
    const token = signToken(env, { sub: legacy, role: 'admin' });
    const response = await create(VALID_CREATE, token).expect(404);
    expect(JSON.stringify(response.body)).toContain('account-not-found');
    expect(JSON.stringify(response.body)).not.toContain(legacy);
  });

  it('whenIdIsNotUuid_then404WithoutEchoOnPatchAndDelete', async () => {
    for (const call of [
      request(app.getHttpServer())
        .patch('/accounts/legacy-id')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ name: 'x' }),
      request(app.getHttpServer()).delete('/accounts/legacy-id').set('Authorization', `Bearer ${tokenA}`),
    ]) {
      const response = await call.expect(404);
      expect(JSON.stringify(response.body)).toContain('account-not-found');
      expect(JSON.stringify(response.body)).not.toContain('legacy-id');
    }
  });
});
