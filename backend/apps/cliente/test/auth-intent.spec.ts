import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { AppModule } from '../src/app.module';
import { withClienteAppRole } from '../src/auth/cliente-app-role';
import { DELIVERY_PORT, type DeliveryPort } from '../src/auth/delivery.port';
import { LOGIN_THROTTLE, type LoginThrottle } from '../src/auth/login-throttle';
import { hashPassword } from '../src/auth/password-hasher';
import { SESSION_STORE, createInMemorySessionStore } from '../src/auth/session-store';
import { CLIENTE_DB, type NamedDatabase } from '../src/database/database.tokens';
import { applyAuthFlowsMigration, cleanupAuthFlows } from './support/auth-flows-fixture';
import { loadB2Env } from './support/b2-gate';
import { applyClienteMigration } from './support/migrate';
import { configureEnv, createTestApp } from './support/setup';

const PREFIX = `intent-${randomUUID().slice(0, 8)}`;
const SUB = `${PREFIX}-dono`;
const OUTRO = `${PREFIX}-outro`;
const PASSWORD = 'senha-com-15-ok';
const NOVA = 'senha-nova-15-ok!';
const OUTRA_SENHA = ['outra', 'senha', '15', 'ok'].join('-');
// Fake de teste: o throttle real é provado em auth-recovery-request.spec.ts.
const OPEN_THROTTLE: LoginThrottle = {
  acquire: () => ({ release: () => undefined }),
  snapshot: () => ({ total: 0, rejected: 0, p95Ms: 0, trackedIps: 0 }),
};

interface DeliveryCall {
  readonly email: string;
  readonly link: string;
}

describe('auth-flows — introspecção, pendingAuthIntent e consumo atômico (RF-05/RF-06)', () => {
  let app: INestApplication;
  let pool: Pool;
  let named: NamedDatabase;
  let calls: DeliveryCall[];

  beforeAll(async () => {
    configureEnv();
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
    pool = new Pool({ connectionString: b2.CLIENTE_DATABASE_URL });
    await applyClienteMigration(pool);
    await applyAuthFlowsMigration(pool);
    for (const [sub, password] of [[SUB, PASSWORD], [OUTRO, PASSWORD]] as const) {
      const hash = await hashPassword(password);
      await withClienteAppRole(pool, sub, async (client) => {
        await client.query(
          'INSERT INTO cliente.credenciais (sub, email, password_hash, role) VALUES ($1, $2, $3, $4)',
          [sub, `${sub}@example.test`, hash, 'admin'],
        );
      });
    }
    calls = [];
    const delivery: DeliveryPort = {
      deliver: vi.fn(async (input) => {
        calls.push({ email: input.email, link: input.link });
      }),
    };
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
      { token: DELIVERY_PORT, value: delivery },
      { token: LOGIN_THROTTLE, value: OPEN_THROTTLE },
    ]);
  });

  afterAll(async () => {
    await app?.close();
    await cleanupAuthFlows(pool, PREFIX);
    await pool.end();
  });

  async function issue(email: string): Promise<{ token: string; intentId: string }> {
    const before = calls.length;
    await request(app.getHttpServer())
      .post('/auth/recovery/request')
      .send({ email })
      .expect(202);
    const link = calls[before].link;
    const token = new URL(`https://local.test${link}`).searchParams.get('token');
    if (!token) throw new Error('link sem token');
    const row = await pool.query(
      `SELECT i.intent_id::text AS id FROM cliente.auth_recovery_tokens r
       JOIN cliente.auth_password_intents i ON i.intent_id = r.intent_id
       WHERE r.token_hash = $1`,
      [await sha256(token)],
    );
    return { token, intentId: String(row.rows[0]?.id ?? '') };
  }

  it('whenTokenIntrospected_then200WritesPendingAuthIntentCookieWithoutRawToken', async () => {
    const { token, intentId } = await issue(`${SUB}@example.test`);
    const response = await request(app.getHttpServer())
      .post('/auth/recovery/introspect')
      .send({ token })
      .expect(200);
    expect(response.body.data.intentId).toBe(intentId);
    expect(response.body.data.origem).toBe('recuperacao');
    expect(JSON.stringify(response.body)).not.toContain(token);
    const cookie = String(response.headers['set-cookie'] ?? '');
    expect(cookie).toContain('pendingAuthIntent=');
    expect(cookie).toContain(`${SUB}:recuperacao:${intentId}`);
    expect(cookie).not.toContain(token);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Max-Age=900/);
  });

  it('whenCookiePresent_thenIntentStatusIsReadableAndCrossOwnerIsDenied', async () => {
    const { token, intentId } = await issue(`${SUB}@example.test`);
    const intro = await request(app.getHttpServer())
      .post('/auth/recovery/introspect')
      .send({ token })
      .expect(200);
    const cookie = headerValue(intro.headers['set-cookie']);
    const status = await request(app.getHttpServer())
      .get('/auth/password/intent')
      .set('Cookie', cookie)
      .expect(200);
    expect(status.body.data).toEqual({
      origem: 'recuperacao',
      estado: 'ativo',
      expiraEm: intro.body.data.expiraEm,
    });
    const crossed = await request(app.getHttpServer())
      .get('/auth/password/intent')
      .set('Cookie', `pendingAuthIntent=${OUTRO}:recuperacao:${intentId}`)
      .expect(410);
    expect(crossed.body.error).toBe('intent-invalid');
    expect(JSON.stringify(crossed.body)).not.toContain(SUB);
  });

  it('whenBadToken_then410NamedErrorWithoutPii', async () => {
    const response = await request(app.getHttpServer())
      .post('/auth/recovery/introspect')
      .send({ token: 'token-inexistente' })
      .expect(410);
    expect(response.body.error).toBe('intent-invalid');
    expect(JSON.stringify(response.body)).not.toContain('token-inexistente');
  });

  it('whenSetPassword_thenAtomicConsumeRevokesFamiliesWithoutIssuingSession', async () => {
    const login = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: `${SUB}@example.test`, password: PASSWORD })
      .expect(200);
    const refreshA = String(login.body.data.refreshToken);
    const second = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: `${SUB}@example.test`, password: PASSWORD })
      .expect(200);
    const refreshB = String(second.body.data.refreshToken);
    const outroLogin = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: `${OUTRO}@example.test`, password: PASSWORD })
      .expect(200);
    const refreshOutro = String(outroLogin.body.data.refreshToken);

    const first = await issue(`${SUB}@example.test`);
    const pending = await issue(`${SUB}@example.test`);
    const intro = await request(app.getHttpServer())
      .post('/auth/recovery/introspect')
      .send({ token: first.token })
      .expect(200);

    const set = await request(app.getHttpServer())
      .post('/auth/password/set')
      .send({ intentId: intro.body.data.intentId, token: first.token, password: NOVA })
      .expect(200);
    expect(set.body).toEqual({ version: 'v1', data: { updated: true } });
    expect(JSON.stringify(set.body)).not.toContain(first.token);
    expect(set.body.data.accessToken).toBeUndefined();
    expect(set.body.data.refreshToken).toBeUndefined();
    const cookie = String(set.headers['set-cookie'] ?? '');
    expect(cookie).toContain('pendingAuthIntent=;');

    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: `${SUB}@example.test`, password: NOVA })
      .expect(200);
    await request(app.getHttpServer())
      .post('/auth/refresh')
      .send({ refreshToken: refreshA })
      .expect(401);
    await request(app.getHttpServer())
      .post('/auth/refresh')
      .send({ refreshToken: refreshB })
      .expect(401);
    await request(app.getHttpServer())
      .post('/auth/refresh')
      .send({ refreshToken: refreshOutro })
      .expect(200);

    const states = await pool.query(
      `SELECT r.estado, r.token_hash FROM cliente.auth_recovery_tokens r
       JOIN cliente.auth_password_intents i ON i.intent_id = r.intent_id
       WHERE i.sub = $1`,
      [SUB],
    );
    expect(states.rowCount).toBeGreaterThanOrEqual(2);
    for (const row of states.rows) {
      if (row.token_hash === (await sha256(first.token))) expect(row.estado).toBe('usado');
      if (row.token_hash === (await sha256(pending.token))) expect(row.estado).toBe('revogado');
    }
    const intents = await pool.query(
      'SELECT estado, consumido_em FROM cliente.auth_password_intents WHERE sub = $1',
      [SUB],
    );
    expect(intents.rows.some((row: { estado: string; consumido_em: unknown }) =>
      row.estado === 'usado' && row.consumido_em !== null)).toBe(true);
  }, 20_000);

  it('whenTokenReused_then410AndNoSecondPasswordChange', async () => {
    const { token } = await issue(`${SUB}@example.test`);
    await request(app.getHttpServer())
      .post('/auth/password/set')
      .send({ intentId: '11111111-1111-4111-8111-111111111111', token, password: OUTRA_SENHA })
      .expect(410);
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: `${SUB}@example.test`, password: OUTRA_SENHA })
      .expect(401);
  }, 15_000);

  it('whenTokenExpired_then410', async () => {
    const { token } = await issue(`${SUB}@example.test`);
    await pool.query(
      `UPDATE cliente.auth_recovery_tokens SET expira_em = now() - interval '1 minute'
       WHERE token_hash = $1`,
      [await sha256(token)],
    );
    const response = await request(app.getHttpServer())
      .post('/auth/recovery/introspect')
      .send({ token })
      .expect(410);
    expect(response.body.error).toBe('intent-expired');
  });
});

async function sha256(value: string): Promise<string> {
  const { createHash } = await import('node:crypto');
  return createHash('sha256').update(value).digest('hex');
}

function headerValue(value: unknown): string {
  if (Array.isArray(value)) return String(value[0] ?? '');
  return String(value ?? '');
}
