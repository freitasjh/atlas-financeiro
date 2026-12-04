import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Response } from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { Pool } from 'pg';
import { AppModule } from '../src/app.module';
import { SESSION_STORE, createInMemorySessionStore } from '../src/auth/session-store';
import { CLIENTE_DB } from '../src/database/database.tokens';
import { USAGE_SOURCE_MISSING } from '../src/categories/categories.service';
import { loadB2Env } from './support/b2-gate';
import { applyClienteMigration } from './support/migrate';
import { namedDbFor } from './support/c2-role';
import { configureEnv, createTestApp, signToken, type TestEnv } from './support/setup';

/**
 * RF-05 / D4 — o guard `assertUsageSource` continua fail-closed quando
 * `cliente.transactions` NÃO existe (banco não migrado). A migration `004` cria
 * a tabela; aqui a fonte é removida DE PROPÓSITO só no banco isolado para
 * provar que as 4 rotas que leem uso falham 503 em vez de devolver 0. Prova num
 * banco isolado, sem mascarar nem tocar o banco compartilhado dos outros specs.
 */
const USER_A = randomUUID();
const CATEGORY = randomUUID();

describe('categories — fonte de uso ausente (RF-05)', () => {
  let admin: Pool;
  let isolated: Pool;
  let app: INestApplication;
  let env: TestEnv;
  let token: string;
  let dbName: string;

  function dsnFor(base: string, name: string): string {
    const url = new URL(base);
    url.pathname = `/${name}`;
    return url.toString();
  }

  function auth() {
    return { Authorization: `Bearer ${token}` };
  }

  function expectUsageSourceMissing(response: Response): void {
    expect(response.status, `esperado 503 explícito, veio ${response.status}`).toBe(503);
    expect(response.body).toMatchObject({
      statusCode: 503,
      message: USAGE_SOURCE_MISSING,
    });
  }

  beforeAll(async () => {
    env = configureEnv();
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
    const base = b2.CLIENTE_DATABASE_URL as string;

    admin = new Pool({ connectionString: base });
    // Garante a role global `cliente_app_role` (DDL 001) sob o lock compartilhado
    // dos outros specs antes de criar o banco isolado, evitando corrida de
    // `CREATE ROLE` entre workers.
    await applyClienteMigration(admin);

    dbName = `cliente_usage_${randomUUID().replace(/-/g, '')}`;
    await admin.query(`CREATE DATABASE "${dbName}"`);

    isolated = new Pool({ connectionString: dsnFor(base, dbName) });
    await applyClienteMigration(isolated);
    // Remove a fonte SÓ neste banco isolado: o guard de 503 continua alcançável.
    await isolated.query('DROP TABLE cliente.transactions');

    // Pré-condição não-vacuosa: a fonte de uso realmente não existe aqui.
    const probe = await isolated.query<{ reg: string | null }>(
      "SELECT to_regclass('cliente.transactions') AS reg",
    );
    expect(probe.rows[0]?.reg, 'banco isolado não deve ter cliente.transactions').toBeNull();

    await isolated.query(
      `INSERT INTO cliente.categories (id, user_id, name, type)
       VALUES ($1, $2, 'Órfã de uso', 'expense')`,
      [CATEGORY, USER_A],
    );

    app = await createTestApp(AppModule, CLIENTE_DB, namedDbFor(isolated), [
      { token: SESSION_STORE, value: createInMemorySessionStore() },
    ]);
    token = signToken(env, { sub: USER_A, role: 'admin' });
  });

  afterAll(async () => {
    await app?.close();
    await isolated?.end();
    if (admin) {
      if (dbName) await admin.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
      await admin.end();
    }
  });

  it('whenTransactionsMissing_thenListFails503InsteadOfZeroUsage', async () => {
    const response = await request(app.getHttpServer()).get('/categories').set(auth());

    expectUsageSourceMissing(response);
    expect(JSON.stringify(response.body)).not.toContain('usageCount');
  });

  it('whenTransactionsMissing_thenUsageRouteFails503', async () => {
    const response = await request(app.getHttpServer())
      .get(`/categories/${CATEGORY}/usage`)
      .set(auth());

    expectUsageSourceMissing(response);
  });

  it('whenTransactionsMissing_thenPatchFails503', async () => {
    const response = await request(app.getHttpServer())
      .patch(`/categories/${CATEGORY}`)
      .set(auth())
      .send({ name: 'Renomeada' });

    expectUsageSourceMissing(response);
    const stored = await isolated.query<{ name: string }>(
      'SELECT name FROM cliente.categories WHERE id = $1',
      [CATEGORY],
    );
    expect(stored.rows[0]?.name, 'patch não pode escrever sem a fonte de uso').toBe(
      'Órfã de uso',
    );
  });

  it('whenTransactionsMissing_thenDeleteFails503AndKeepsRow', async () => {
    const response = await request(app.getHttpServer())
      .delete(`/categories/${CATEGORY}`)
      .set(auth());

    expectUsageSourceMissing(response);
    const stored = await isolated.query('SELECT 1 FROM cliente.categories WHERE id = $1', [
      CATEGORY,
    ]);
    expect(stored.rowCount, 'sem contagem não se pode liberar o DELETE').toBe(1);
  });
});
