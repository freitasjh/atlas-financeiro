import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { Pool } from 'pg';
import { AppModule } from '../src/app.module';
import { SESSION_STORE, createInMemorySessionStore } from '../src/auth/session-store';
import { CLIENTE_DB } from '../src/database/database.tokens';
import { loadB2Env } from './support/b2-gate';
import { applyClienteMigration } from './support/migrate';
import { namedDbFor } from './support/c2-role';
import {
  configureEnv,
  createTestApp,
  signToken,
  unsignedToken,
  type TestEnv,
} from './support/setup';

/**
 * RF-01 / RF-02 / RF-04 — borda `categories` contra Postgres real (CLIENTE_DB).
 * Dono vem só do token; leitura sempre filtra `user_id`; create/update
 * preservam `name`/`type`/`color_hex`; 404 nunca revela a linha estrangeira.
 */
const USER_A = randomUUID();
const USER_B = randomUUID();
const A_ALFA = randomUUID();
const A_ZETA = randomUUID();
const B_BETA = randomUUID();
const USERS = [USER_A, USER_B];

describe('categories — RF-01/RF-02/RF-04', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;
  let tokenA: string;
  let tokenB: string;

  async function resetRows(): Promise<void> {
    await pool.query(
      'DELETE FROM cliente.transactions WHERE user_id = ANY($1::uuid[])',
      [USERS],
    );
    await pool.query(
      'DELETE FROM cliente.categories WHERE user_id = ANY($1::uuid[])',
      [USERS],
    );
    await pool.query(
      `INSERT INTO cliente.categories (id, user_id, name, type, color_hex) VALUES
        ($1, $2, 'Zeta', 'expense', '00ff00'),
        ($3, $2, 'Alfa', 'income', NULL),
        ($4, $5, 'Beta', 'expense', 'ff0000')`,
      [A_ZETA, USER_A, A_ALFA, B_BETA, USER_B],
    );
    await pool.query(
      `INSERT INTO cliente.transactions
         (id, user_id, category_id, account_id, amount_cents, type, date) VALUES
        ($1, $2, $3, gen_random_uuid(), 0, 'expense', '2026-01-01'),
        ($4, $2, $3, gen_random_uuid(), 0, 'expense', '2026-01-01')`,
      [randomUUID(), USER_A, A_ZETA, randomUUID()],
    );
  }

  function api(method: 'get' | 'post' | 'patch' | 'delete', path: string, token?: string) {
    const call = request(app.getHttpServer())[method](path);
    return token ? call.set('Authorization', `Bearer ${token}`) : call;
  }

  beforeAll(async () => {
    env = configureEnv();
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
    pool = new Pool({ connectionString: b2.CLIENTE_DATABASE_URL });
    await applyClienteMigration(pool);
    app = await createTestApp(AppModule, CLIENTE_DB, namedDbFor(pool), [
      { token: SESSION_STORE, value: createInMemorySessionStore() },
    ]);
    tokenA = signToken(env, { sub: USER_A, role: 'admin' });
    tokenB = signToken(env, { sub: USER_B, role: 'admin' });
  });

  beforeEach(async () => {
    await resetRows();
  });

  afterAll(async () => {
    await app?.close();
    if (pool) {
      await pool.query(
        'DELETE FROM cliente.transactions WHERE user_id = ANY($1::uuid[])',
        [USERS],
      );
      await pool.query(
        'DELETE FROM cliente.categories WHERE user_id = ANY($1::uuid[])',
        [USERS],
      );
      await pool.end();
    }
  });

  describe('RF-01 — dono exclusivamente de Principal.sub', () => {
    it('whenOwnerCreates_thenRowBelongsToTokenSubject', async () => {
      const response = await api('post', '/categories', tokenA).send({
        name: 'Nova',
        type: 'expense',
        color: 'abcdef',
      });

      expect(response.status).toBe(201);
      const stored = await pool.query<{ user_id: string; color_hex: string | null }>(
        'SELECT user_id, color_hex FROM cliente.categories WHERE id = $1',
        [response.body.data.id],
      );
      expect(stored.rows[0]).toEqual({ user_id: USER_A, color_hex: 'abcdef' });
    });

    it('whenPayloadCarriesOwner_then400NamesFieldAndDoesNotInsert', async () => {
      const countFor = async (): Promise<number> => {
        const result = await pool.query<{ n: number }>(
          'SELECT count(*)::int AS n FROM cliente.categories WHERE user_id = ANY($1::uuid[])',
          [USERS],
        );
        return result.rows[0].n;
      };
      const before = await countFor();
      const response = await api('post', '/categories', tokenA).send({
        name: 'Nova',
        type: 'expense',
        user_id: USER_B,
      });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ version: 'v1', field: 'user_id' });
      expect(await countFor()).toBe(before);
    });

    it('whenPayloadCarriesTenant_then400NamesField', async () => {
      const response = await api('post', '/categories', tokenA).send({
        name: 'Nova',
        type: 'expense',
        tenant_id: randomUUID(),
      });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ version: 'v1', field: 'tenant_id' });
    });

    it('whenTokenSubIsNotUuid_then404WithoutEchoOr401', async () => {
      const nonUuid = 'legacy-user-sem-uuid';
      const token = signToken(env, { sub: nonUuid, role: 'admin' });

      const list = await api('get', '/categories', token);
      const usage = await api('get', `/categories/${A_ALFA}/usage`, token);
      const patch = await api('patch', `/categories/${A_ALFA}`, token).send({ name: 'X' });
      const remove = await api('delete', `/categories/${A_ALFA}`, token);

      for (const response of [list, usage, patch, remove]) {
        expect(response.status).toBe(404);
        expect(JSON.stringify(response.body)).toContain('category-not-found');
        expect(JSON.stringify(response.body)).not.toContain(nonUuid);
      }
    });

    it('whenNoTokenOrUnsignedToken_then401', async () => {
      await api('get', '/categories').expect(401);
      await api(
        'get',
        '/categories',
        unsignedToken({ sub: USER_A, role: 'admin' }),
      ).expect(401);
    });
  });

  describe('RF-02 — leitura sempre filtrada pelo dono', () => {
    it('whenOwnerLists_thenOnlyOwnRowsOrderedByNameWithBatchUsage', async () => {
      const response = await api('get', '/categories', tokenA);

      expect(response.status).toBe(200);
      expect(response.body.version).toBe('v1');
      expect(response.body.data.map((item: { name: string }) => item.name)).toEqual([
        'Alfa',
        'Zeta',
      ]);
      expect(response.body.data.map((item: { id: string }) => item.id)).toEqual([
        A_ALFA,
        A_ZETA,
      ]);
      expect(
        response.body.data.find((item: { id: string }) => item.id === A_ZETA).usageCount,
      ).toBe(2);
      expect(
        response.body.data.find((item: { id: string }) => item.id === A_ALFA).usageCount,
      ).toBe(0);
    });

    it('whenSecondOwnerLists_thenNeverSeesFirstOwnerRow', async () => {
      const response = await api('get', '/categories', tokenB);

      expect(response.status).toBe(200);
      expect(response.body.data.map((item: { id: string }) => item.id)).toEqual([B_BETA]);
    });

    it('whenOwnerReadsUsageOfForeignCategory_then404', async () => {
      const response = await api('get', `/categories/${B_BETA}/usage`, tokenA);

      expect(response.status).toBe(404);
      expect(JSON.stringify(response.body)).toContain('category-not-found');
      expect(JSON.stringify(response.body)).not.toContain(B_BETA);
      expect(JSON.stringify(response.body)).not.toContain(USER_B);
    });

    it('whenOwnerPatchesForeignCategory_then404WithoutPii', async () => {
      const response = await api('patch', `/categories/${B_BETA}`, tokenA).send({
        name: 'Invadida',
      });

      expect(response.status).toBe(404);
      expect(JSON.stringify(response.body)).not.toContain(B_BETA);
      const stored = await pool.query<{ name: string }>(
        'SELECT name FROM cliente.categories WHERE id = $1',
        [B_BETA],
      );
      expect(stored.rows[0].name).toBe('Beta');
    });
  });

  describe('RF-04 — escrita preserva name/type/color_hex', () => {
    it('whenCreating_thenMapsColorToColorHexAndStartsUsageZero', async () => {
      const response = await api('post', '/categories', tokenA).send({
        name: '  Lazer  ',
        type: 'expense',
        color: 'ff0808',
      });

      expect(response.status).toBe(201);
      expect(response.body.data).toMatchObject({
        name: 'Lazer',
        type: 'expense',
        color: 'ff0808',
        usageCount: 0,
      });
      const stored = await pool.query<{ name: string; color_hex: string | null }>(
        'SELECT name, color_hex FROM cliente.categories WHERE id = $1',
        [response.body.data.id],
      );
      expect(stored.rows[0]).toEqual({ name: 'Lazer', color_hex: 'ff0808' });
    });

    it('whenUpdatingPartially_thenPreservesOtherFields', async () => {
      const response = await api('patch', `/categories/${A_ZETA}`, tokenA).send({
        name: 'Zeta Renomeada',
      });

      expect(response.status).toBe(200);
      expect(response.body.data).toMatchObject({
        id: A_ZETA,
        name: 'Zeta Renomeada',
        type: 'expense',
        color: '00ff00',
        usageCount: 2,
      });
    });

    it('whenColorIsNull_thenClearsColorHex', async () => {
      const response = await api('patch', `/categories/${A_ZETA}`, tokenA).send({
        color: null,
      });

      expect(response.status).toBe(200);
      expect(response.body.data.color).toBeNull();
      const stored = await pool.query<{ color_hex: string | null }>(
        'SELECT color_hex FROM cliente.categories WHERE id = $1',
        [A_ZETA],
      );
      expect(stored.rows[0].color_hex).toBeNull();
    });

    it('whenBodyIsEmptyPatch_thenReturnsCurrentRowWithoutWriting', async () => {
      const response = await api('patch', `/categories/${A_ALFA}`, tokenA).send({});

      expect(response.status).toBe(200);
      expect(response.body.data).toMatchObject({
        id: A_ALFA,
        name: 'Alfa',
        type: 'income',
        color: null,
      });
    });

    it('whenCreatingWithInvalidType_then400NamingField', async () => {
      const response = await api('post', '/categories', tokenA).send({
        name: 'X',
        type: 'transfer',
      });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ version: 'v1', field: 'type' });
    });
  });

  describe('RF-10 — parent_id/is_system fora do contrato', () => {
    it('whenParentIdSent_then400NamesField', async () => {
      const response = await api('post', '/categories', tokenA).send({
        name: 'Sub',
        type: 'expense',
        parent_id: randomUUID(),
      });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ version: 'v1', field: 'parent_id' });
    });

    it('whenIsSystemSent_then400NamesField', async () => {
      const response = await api('post', '/categories', tokenA).send({
        name: 'Sys',
        type: 'expense',
        is_system: true,
      });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ version: 'v1', field: 'is_system' });
    });
  });
});
