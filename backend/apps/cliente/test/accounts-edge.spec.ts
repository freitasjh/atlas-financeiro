import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { AppModule } from '../src/app.module';
import { SESSION_STORE, createInMemorySessionStore } from '../src/auth/session-store';
import { CLIENTE_DB, type NamedDatabase } from '../src/database/database.tokens';
import { loadB2Env } from './support/b2-gate';
import { applyClienteMigration } from './support/migrate';
import { applyAccountsSchema } from './support/accounts-schema';
import { configureEnv, createTestApp, signToken, unsignedToken, type TestEnv } from './support/setup';

/**
 * RF-03 / RF-05 — borda accounts no app dono contra Postgres real.
 * Dono vem do token (sub), nunca do payload; promoção atômica; 204 sem corpo.
 */
const USER_A = randomUUID();
const USER_B = randomUUID();
const A_DEFAULT = randomUUID();
const A_SECOND = randomUUID();
const A_THIRD = randomUUID();
const B_DEFAULT = randomUUID();
const B_SECOND = randomUUID();
const ALL_USERS = [USER_A, USER_B];

describe('POST /accounts/set-default no app cliente', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;
  let tokenA: string;
  let tokenB: string;

  async function defaultsOf(userId: string): Promise<string[]> {
    const result = await pool.query<{ id: string }>(
      'SELECT id FROM cliente.accounts WHERE user_id = $1 AND is_default ORDER BY id',
      [userId],
    );
    return result.rows.map((row) => row.id);
  }

  async function resetDefaults(): Promise<void> {
    await pool.query(
      'UPDATE cliente.accounts SET is_default = false WHERE user_id = ANY($1::uuid[])',
      [ALL_USERS],
    );
    await pool.query(
      'UPDATE cliente.accounts SET is_default = true WHERE id = ANY($1::uuid[])',
      [[A_DEFAULT, B_DEFAULT]],
    );
  }

  function post(body: Record<string, unknown>, token?: string) {
    const call = request(app.getHttpServer()).post('/accounts/set-default');
    return token ? call.set('Authorization', `Bearer ${token}`).send(body) : call.send(body);
  }

  beforeAll(async () => {
    env = configureEnv();
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();

    pool = new Pool({ connectionString: b2.CLIENTE_DATABASE_URL });
    await applyClienteMigration(pool);
    await applyAccountsSchema(pool);
    await pool.query('DELETE FROM cliente.accounts WHERE user_id = ANY($1::uuid[])', [ALL_USERS]);
    await pool.query(
      `INSERT INTO cliente.accounts (id, user_id, is_default) VALUES
        ($1, $2, true), ($3, $2, false), ($4, $2, false),
        ($5, $6, true), ($7, $6, false)`,
      [A_DEFAULT, USER_A, A_SECOND, A_THIRD, B_DEFAULT, USER_B, B_SECOND],
    );

    const named = {
      token: CLIENTE_DB,
      schema: 'cliente',
      role: 'cliente_app_role',
      url: '',
      pool,
      db: drizzle(pool),
      probe: vi.fn(async () => true),
    } as unknown as NamedDatabase;

    app = await createTestApp(AppModule, CLIENTE_DB, named, [
      { token: SESSION_STORE, value: createInMemorySessionStore() },
    ]);

    tokenA = signToken(env, { sub: USER_A, role: 'admin' });
    tokenB = signToken(env, { sub: USER_B, role: 'admin' });
  });

  beforeEach(async () => {
    await resetDefaults();
  });

  afterAll(async () => {
    await app?.close();
    if (pool) {
      await pool.query('DELETE FROM cliente.accounts WHERE user_id = ANY($1::uuid[])', [ALL_USERS]);
      await pool.end();
    }
  });

  it('whenPromotingOwnedAccount_thenReturns204WithoutBodyAndUnsetsPreviousDefault', async () => {
    const response = await post({ accountId: A_SECOND }, tokenA).expect(204);

    expect(response.text).toBe('');
    expect(response.body).toEqual({});
    expect(await defaultsOf(USER_A)).toEqual([A_SECOND]);
  });

  it('whenPromotingSameAccountTwice_thenStays204AndKeepsSingleDefault', async () => {
    await post({ accountId: A_SECOND }, tokenA).expect(204);
    await post({ accountId: A_SECOND }, tokenA).expect(204);

    expect(await defaultsOf(USER_A)).toEqual([A_SECOND]);
  });

  it('whenPromotingAccountAmongThree_thenOnlyNewDefaultRemains', async () => {
    await post({ accountId: A_THIRD }, tokenA).expect(204);

    expect(await defaultsOf(USER_A)).toEqual([A_THIRD]);
    expect(await defaultsOf(USER_B)).toEqual([B_DEFAULT]);
  });

  it('whenPayloadCarriesOwner_thenReturns400NamingFieldAndDoesNotMutate', async () => {
    const response = await post({ accountId: A_SECOND, userId: USER_B }, tokenA).expect(400);

    expect(JSON.stringify(response.body)).toContain('userId');
    expect(await defaultsOf(USER_A)).toEqual([A_DEFAULT]);
  });

  it('whenPayloadCarriesTenant_thenReturns400NamingField', async () => {
    const response = await post({ accountId: A_SECOND, tenantId: randomUUID() }, tokenA).expect(400);

    expect(JSON.stringify(response.body)).toContain('tenantId');
    expect(await defaultsOf(USER_A)).toEqual([A_DEFAULT]);
  });

  it('whenAccountIdIsNotUuid_thenReturns400NamingField', async () => {
    const response = await post({ accountId: 'nao-e-uuid' }, tokenA).expect(400);

    expect(JSON.stringify(response.body)).toContain('accountId');
    expect(await defaultsOf(USER_A)).toEqual([A_DEFAULT]);
  });

  it('whenNoToken_thenReturns401AndDoesNotMutate', async () => {
    await post({ accountId: A_SECOND }).expect(401);

    expect(await defaultsOf(USER_A)).toEqual([A_DEFAULT]);
  });

  it('whenUnsignedToken_thenReturns401', async () => {
    await post({ accountId: A_SECOND }, unsignedToken({ sub: USER_A, role: 'admin' })).expect(401);

    expect(await defaultsOf(USER_A)).toEqual([A_DEFAULT]);
  });

  it('whenTokenSubIsNotUuid_thenReturns404AccountNotFoundWithoutMutating', async () => {
    // Contrato: `Principal.sub` é string qualquer; `accounts.user_id` é uuid.
    // Sub válido no token mas não-UUID não pode possuir conta ⇒ 404 fixo,
    // antes de qualquer escrita e sem ecoar o sub.
    const nonUuidSub = 'legacy-user-sem-uuid';
    const token = signToken(env, { sub: nonUuidSub, role: 'admin' });

    const response = await post({ accountId: A_SECOND }, token).expect(404);

    const serialized = JSON.stringify(response.body);
    expect(serialized).toContain('account-not-found');
    expect(serialized).not.toContain(nonUuidSub);
    expect(await defaultsOf(USER_A)).toEqual([A_DEFAULT]);
    expect(await defaultsOf(USER_B)).toEqual([B_DEFAULT]);
  });

  it('whenAccountBelongsToAnotherUser_thenReturns404AccountNotFoundWithoutPii', async () => {
    const response = await post({ accountId: B_SECOND }, tokenA).expect(404);

    const serialized = JSON.stringify(response.body);
    expect(serialized).toContain('account-not-found');
    expect(serialized).not.toContain(B_SECOND);
    expect(serialized).not.toContain(USER_B);
    expect(await defaultsOf(USER_A)).toEqual([A_DEFAULT]);
    expect(await defaultsOf(USER_B)).toEqual([B_DEFAULT]);
  });

  it('whenAccountDoesNotExist_thenReturns404AccountNotFound', async () => {
    const response = await post({ accountId: randomUUID() }, tokenA).expect(404);

    expect(JSON.stringify(response.body)).toContain('account-not-found');
    expect(await defaultsOf(USER_A)).toEqual([A_DEFAULT]);
  });

  it('whenTwoUsersPromote_thenEachKeepsExactlyOneDefault', async () => {
    await post({ accountId: A_SECOND }, tokenA).expect(204);
    await post({ accountId: B_SECOND }, tokenB).expect(204);

    expect(await defaultsOf(USER_A)).toEqual([A_SECOND]);
    expect(await defaultsOf(USER_B)).toEqual([B_SECOND]);
  });
});
