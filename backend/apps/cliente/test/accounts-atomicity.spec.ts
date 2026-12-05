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
  accountExists,
  accountRow,
  defaultsOf,
  deleteAccounts,
  installAccountsWriteFault,
  removeAccountsWriteFault,
  seedAccounts,
  snapshotAccount,
  startAccountsApp,
} from './support/accounts-fixture';

/**
 * RF-07 — prova LOCAL E1, não produção (E2 aberto). Falha injetada depois da
 * escrita e antes do commit reverte tudo; `23505`/`40P01` ⇒ 409
 * `account-conflict`, sem retry e sem 500 com detalhe; criação concorrente de
 * principal mantém no máximo uma principal.
 */
const USER_A = randomUUID();
const USERS = [USER_A];
const SENTINEL = `__atomic_sentinel_${process.pid}`;
const SENTINEL_ACCOUNT = randomUUID();

describe('RF-07 — atomicidade, lock e conflito de accounts', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;
  let tokenA: string;

  async function seed(): Promise<void> {
    await deleteAccounts(pool, USERS);
    await seedAccounts(pool, [
      accountRow({
        id: SENTINEL_ACCOUNT,
        userId: USER_A,
        name: SENTINEL,
        isDefault: true,
        initialBalanceCents: 1000,
        currentBalanceCents: 1000,
      }),
    ]);
  }

  function create(body: Record<string, unknown>) {
    return request(app.getHttpServer())
      .post('/accounts')
      .set('Authorization', `Bearer ${tokenA}`)
      .send(body);
  }

  async function accountIdsNamed(name: string): Promise<string[]> {
    const rows = await pool.query<{ id: string }>(
      'SELECT id FROM cliente.accounts WHERE user_id = $1 AND name = $2',
      [USER_A, name],
    );
    return rows.rows.map((row) => row.id);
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

  beforeEach(async () => {
    await removeAccountsWriteFault(pool).catch(() => undefined);
    await seed();
  });

  afterAll(async () => {
    await app?.close();
    if (pool) {
      await removeAccountsWriteFault(pool).catch(() => undefined);
      await deleteAccounts(pool, USERS);
      await pool.end();
    }
  });

  it('whenCreateFailsAfterInsert_thenNoPartialAccountAndPreviousDefault', async () => {
    await installAccountsWriteFault(pool, SENTINEL, 'P0001');
    const name = `nova_${randomUUID()}`;

    const response = await create({
      name,
      type: 'checking',
      initialBalanceCents: 100,
      isDefault: true,
    }).expect(500);

    const serialized = JSON.stringify(response.body);
    expect(serialized).not.toContain('injected');
    expect(serialized).not.toContain('PG');
    expect(await accountIdsNamed(name)).toEqual([]);
    expect(await defaultsOf(pool, USER_A)).toEqual([SENTINEL_ACCOUNT]);
    expect((await snapshotAccount(pool, SENTINEL_ACCOUNT)).currentCents).toBe(1000);
  });

  it('whenUpdateFailsBeforeCommit_thenPreviousMetadataSurvives', async () => {
    await installAccountsWriteFault(pool, SENTINEL, 'P0001');

    await request(app.getHttpServer())
      .patch(`/accounts/${SENTINEL_ACCOUNT}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ name: 'alterado', color: '#000000' })
      .expect(500);

    const stored = await snapshotAccount(pool, SENTINEL_ACCOUNT);
    expect(stored.name).toBe(SENTINEL);
    expect(stored.color).toBeNull();
    expect(stored.currentCents).toBe(1000);
  });

  it('whenDeleteFailsBeforeCommit_thenAccountSurvives', async () => {
    await installAccountsWriteFault(pool, SENTINEL, 'P0001');

    await request(app.getHttpServer())
      .delete(`/accounts/${SENTINEL_ACCOUNT}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(500);

    expect(await accountExists(pool, SENTINEL_ACCOUNT)).toBe(true);
    expect((await snapshotAccount(pool, SENTINEL_ACCOUNT)).currentCents).toBe(1000);
  });

  it('whenPromotionHitsUniqueViolation_then409AccountConflictAndNoPartialRow', async () => {
    await installAccountsWriteFault(pool, SENTINEL, '23505');
    const name = `conflito_${randomUUID()}`;

    const response = await create({
      name,
      type: 'checking',
      initialBalanceCents: 1,
      isDefault: true,
    }).expect(409);

    expect(response.body).toEqual({ version: 'v1', error: 'account-conflict' });
    expect(await accountIdsNamed(name)).toEqual([]);
    expect(await defaultsOf(pool, USER_A)).toEqual([SENTINEL_ACCOUNT]);
  });

  it('whenPromotionHitsDeadlock_then409AccountConflictWithoutInternalDetail', async () => {
    await installAccountsWriteFault(pool, SENTINEL, '40P01');
    const name = `deadlock_${randomUUID()}`;

    const response = await create({
      name,
      type: 'checking',
      initialBalanceCents: 1,
      isDefault: true,
    }).expect(409);

    expect(response.body).toEqual({ version: 'v1', error: 'account-conflict' });
    expect(JSON.stringify(response.body)).not.toContain('40P01');
    expect(await accountIdsNamed(name)).toEqual([]);
  });

  it('whenTwoCreatesRaceForDefault_thenAtMostOneDefaultAndRollbackLoser', async () => {
    const names = [`race_a_${randomUUID()}`, `race_b_${randomUUID()}`];

    const responses = await Promise.all(
      names.map((name) =>
        create({
          name,
          type: 'checking',
          initialBalanceCents: 1,
          isDefault: true,
        }),
      ),
    );

    const statuses = responses.map((response) => response.status).sort();
    expect(statuses.every((status) => status === 201 || status === 409)).toBe(true);
    expect(statuses).toContain(201);

    const created = (
      await Promise.all(names.map((name) => accountIdsNamed(name)))
    ).flat();
    const successCount = statuses.filter((status) => status === 201).length;
    expect(created).toHaveLength(successCount);

    const defaults = await defaultsOf(pool, USER_A);
    expect(defaults).toHaveLength(1);
    expect(created).toContain(defaults[0]);
  });

  it('whenCreateReturns201WithDefault_thenAccountAndPromotionShareOneCommit', async () => {
    await removeAccountsWriteFault(pool);
    const response = await create({
      name: `ok_${randomUUID()}`,
      type: 'checking',
      initialBalanceCents: 777,
      isDefault: true,
    }).expect(201);

    const item = accountEnvelope.parse(response.body).data;
    expect(item.isDefault).toBe(true);
    expect(await defaultsOf(pool, USER_A)).toEqual([item.id]);
    expect((await snapshotAccount(pool, item.id)).currentCents).toBe(777);
  });
});
