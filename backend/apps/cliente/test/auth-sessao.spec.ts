import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import {
  logoutRequest,
  logoutResponse,
  meEnvelope,
} from '@shared/v1';
import { AppModule } from '../src/app.module';
import { withClienteAppRole } from '../src/auth/cliente-app-role';
import { hashPassword } from '../src/auth/password-hasher';
import { CLIENTE_DB, type NamedDatabase } from '../src/database/database.tokens';
import { SESSION_STORE, createInMemorySessionStore } from '../src/auth/session-store';
import { loadB2Env } from './support/b2-gate';
import { applyClienteMigration } from './support/migrate';
import { configureEnv, createTestApp, signToken, type TestEnv } from './support/setup';

const PREFIX = `authsessao-${randomUUID().slice(0, 8)}`;

describe('contrato v1 aditivo de sessão (me/logout)', () => {
  it('whenMeEnvelopeParsed_thenVersionV1WithIdEmailRole', () => {
    const body = {
      version: 'v1',
      data: { id: 'sub-1', email: 'cliente@example.test', role: 'admin' },
    };
    expect(meEnvelope.safeParse(body).success).toBe(true);
    expect(meEnvelope.safeParse({ version: 'v2', data: body.data }).success).toBe(false);
    expect(
      meEnvelope.safeParse({ version: 'v1', data: { ...body.data, injected: 'x' } }).success,
    ).toBe(false);
  });

  it('whenLogoutSchemasParsed_thenStrictRequestAndEnvelopeResponse', () => {
    expect(logoutRequest.safeParse({ refreshToken: 'opaco' }).success).toBe(true);
    expect(logoutRequest.safeParse({ refreshToken: '' }).success).toBe(false);
    expect(logoutRequest.safeParse({ refreshToken: 'opaco', sub: 'outro' }).success).toBe(false);
    expect(logoutResponse.safeParse({ version: 'v1', data: { revoked: true } }).success).toBe(
      true,
    );
    expect(logoutResponse.safeParse({ version: 'v2', data: { revoked: true } }).success).toBe(
      false,
    );
  });
});

describe('sessão do app cliente: GET /auth/me e POST /auth/logout', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;
  let named: NamedDatabase;

  beforeAll(async () => {
    env = configureEnv();
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
    pool = new Pool({ connectionString: b2.CLIENTE_DATABASE_URL });
    await applyClienteMigration(pool);
    named = {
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
  });

  afterAll(async () => {
    await app?.close();
    if (pool) {
      await pool.query('DELETE FROM cliente.revogacoes WHERE sub LIKE $1', [`${PREFIX}%`]);
      await pool.query('DELETE FROM cliente.refresh_tokens WHERE sub LIKE $1', [`${PREFIX}%`]);
      await pool.query('DELETE FROM cliente.credenciais WHERE sub LIKE $1', [`${PREFIX}%`]);
      await pool.end();
    }
  });

  async function seed(sub: string, password: string): Promise<void> {
    const stored = await hashPassword(password);
    await withClienteAppRole(pool, sub, async (client) => {
      await client.query(
        'INSERT INTO cliente.credenciais (sub, email, password_hash, role) VALUES ($1, $2, $3, $4)',
        [sub, `${sub}@example.test`, stored, 'admin'],
      );
    });
  }

  async function login(sub: string): Promise<{ accessToken: string; refreshToken: string }> {
    const response = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: `${sub}@example.test`, password: 'senha-com-15-ok' })
      .expect(200);
    return {
      accessToken: response.body.data.accessToken as string,
      refreshToken: response.body.data.refreshToken as string,
    };
  }

  it('whenMeCalledWithToken_then200WithIdEmailRole', async () => {
    const sub = `${PREFIX}-me`;
    await seed(sub, 'senha-com-15-ok');
    const { accessToken } = await login(sub);
    const response = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
    expect(response.body.version).toBe('v1');
    expect(response.body.data).toEqual({ id: sub, email: `${sub}@example.test`, role: 'admin' });
    expect(meEnvelope.safeParse(response.body).success).toBe(true);
  });

  it('whenMeCalledWithoutToken_then401', async () => {
    await request(app.getHttpServer()).get('/auth/me').expect(401);
  });

  it('whenMeCalledWithCrossAppToken_then401', async () => {
    const token = signToken(env, { sub: `${PREFIX}-xapp`, role: 'admin' }, { context: 'control-plane' });
    const response = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(401);
    expect(JSON.stringify(response.body)).not.toContain(PREFIX);
  });

  it('whenLogoutCalled_then200IdempotentAndRefreshRefused', async () => {
    const sub = `${PREFIX}-logout`;
    await seed(sub, 'senha-com-15-ok');
    const { accessToken, refreshToken } = await login(sub);
    const server = app.getHttpServer();

    const first = await request(server)
      .post('/auth/logout')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ refreshToken })
      .expect(200);
    expect(first.body).toEqual({ version: 'v1', data: { revoked: true } });
    expect(logoutResponse.safeParse(first.body).success).toBe(true);

    await request(server).post('/auth/refresh').send({ refreshToken }).expect(401);

    // Access da sessão encerrada também cai: revogação via SESSION_STORE.
    await request(server)
      .get('/auth/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(403);

    // Idempotente: nova sessão revogando a família já revogada ainda dá 200.
    const retry = await login(sub);
    await request(server)
      .post('/auth/logout')
      .set('Authorization', `Bearer ${retry.accessToken}`)
      .send({ refreshToken })
      .expect(200);
  });

  it('whenLogoutCalledWithoutToken_then401', async () => {
    await request(app.getHttpServer())
      .post('/auth/logout')
      .send({ refreshToken: 'opaco-qualquer' })
      .expect(401);
  });
});
