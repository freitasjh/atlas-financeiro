import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { AppModule } from '../src/app.module';
import { withClienteAppRole } from '../src/auth/cliente-app-role';
import { hashPassword } from '../src/auth/password-hasher';
import { LOGIN_THROTTLE, type LoginThrottle } from '../src/auth/login-throttle';
import { SESSION_STORE, createInMemorySessionStore } from '../src/auth/session-store';
import { CLIENTE_DB, type NamedDatabase } from '../src/database/database.tokens';
import { applyAuthFlowsMigration, cleanupAuthFlows } from './support/auth-flows-fixture';
import { loadB2Env } from './support/b2-gate';
import { applyClienteMigration } from './support/migrate';
import { configureEnv, createTestApp, signToken, type TestEnv } from './support/setup';

const PREFIX = `change-${randomUUID().slice(0, 8)}`;
const SUB = `${PREFIX}-dono`;
const OUTRO = `${PREFIX}-outro`;
const PASSWORD = 'senha-com-15-ok';
const NOVA = 'senha-trocada-15';
const WRONG_NEW = ['senha', 'nova', '15', 'aqui'].join('-');
// Fake de teste: login é usado só para obter refresh; o throttle real tem spec própria.
const OPEN_THROTTLE: LoginThrottle = {
  acquire: () => ({ release: () => undefined }),
  snapshot: () => ({ total: 0, rejected: 0, p95Ms: 0, trackedIps: 0 }),
};

describe('auth-flows — troca autenticada re-verificada (RF-07/RF-08)', () => {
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
    await applyAuthFlowsMigration(pool);
    for (const sub of [SUB, OUTRO]) {
      const hash = await hashPassword(PASSWORD);
      await withClienteAppRole(pool, sub, async (client) => {
        await client.query(
          'INSERT INTO cliente.credenciais (sub, email, password_hash, role) VALUES ($1, $2, $3, $4)',
          [sub, `${sub}@example.test`, hash, 'admin'],
        );
      });
    }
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
      { token: LOGIN_THROTTLE, value: OPEN_THROTTLE },
    ]);
  });

  afterAll(async () => {
    await app?.close();
    await cleanupAuthFlows(pool, PREFIX);
    await pool.end();
  });

  async function login(sub: string, password = PASSWORD): Promise<string> {
    const response = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: `${sub}@example.test`, password })
      .expect(200);
    return String(response.body.data.refreshToken);
  }

  it('whenCurrentPasswordCorrect_then200AndAllOwnerFamiliesRevoked', async () => {
    const refreshA = await login(SUB);
    const refreshB = await login(SUB);
    const refreshOutro = await login(OUTRO);
    const access = signToken(env, { sub: SUB, role: 'admin' });
    const response = await request(app.getHttpServer())
      .post('/auth/password/change')
      .set('Authorization', `Bearer ${access}`)
      .send({ currentPassword: PASSWORD, password: NOVA })
      .expect(200);
    expect(response.body).toEqual({ version: 'v1', data: { updated: true } });
    expect(JSON.stringify(response.body)).not.toContain(PASSWORD);
    expect(JSON.stringify(response.body)).not.toContain(NOVA);

    await request(app.getHttpServer()).post('/auth/refresh').send({ refreshToken: refreshA }).expect(401);
    await request(app.getHttpServer()).post('/auth/refresh').send({ refreshToken: refreshB }).expect(401);
    await request(app.getHttpServer()).post('/auth/refresh').send({ refreshToken: refreshOutro }).expect(200);
    await login(SUB, NOVA);
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: `${SUB}@example.test`, password: PASSWORD })
      .expect(401);
  }, 20_000);

  it('whenCurrentPasswordWrong_then401NamedErrorWithoutPiiAndNoWrite', async () => {
    const refresh = await login(OUTRO);
    const access = signToken(env, { sub: OUTRO, role: 'admin' });
    const response = await request(app.getHttpServer())
      .post('/auth/password/change')
      .set('Authorization', `Bearer ${access}`)
      .send({ currentPassword: 'senha-errada-15', password: WRONG_NEW })
      .expect(401);
    expect(response.body.error).toBe('password-invalid');
    expect(JSON.stringify(response.body)).not.toContain('senha-errada-15');
    expect(JSON.stringify(response.body)).not.toContain('senha-nova-15-aqui');
    await request(app.getHttpServer()).post('/auth/refresh').send({ refreshToken: refresh }).expect(200);
    await login(OUTRO, PASSWORD);
  }, 15_000);

  it('whenOwnerFieldOrShortPassword_then400NamedField', async () => {
    const access = signToken(env, { sub: SUB, role: 'admin' });
    const owner = await request(app.getHttpServer())
      .post('/auth/password/change')
      .set('Authorization', `Bearer ${access}`)
      .send({ currentPassword: PASSWORD, password: NOVA, sub: OUTRO })
      .expect(400);
    expect(owner.body.field).toBe('sub');
    const short = await request(app.getHttpServer())
      .post('/auth/password/change')
      .set('Authorization', `Bearer ${access}`)
      .send({ currentPassword: PASSWORD, password: 'a'.repeat(14) })
      .expect(400);
    expect(short.body.field).toBe('password');
  });

  it('whenNoBearer_then401', async () => {
    await request(app.getHttpServer())
      .post('/auth/password/change')
      .send({ currentPassword: PASSWORD, password: NOVA })
      .expect(401);
  });
});
