import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { AppModule } from '../src/app.module';
import { withClienteAppRole } from '../src/auth/cliente-app-role';
import {
  AUTH_FLOWS_SMOKE_DIR,
  DELIVERY_PORT,
  HARNESS_LINK_FILE,
  HarnessDeliveryAdapter,
  smokeArtifactDirectory,
  type DeliveryPort,
} from '../src/auth/delivery.port';
import { hashPassword } from '../src/auth/password-hasher';
import { LOGIN_THROTTLE, createLoginThrottle } from '../src/auth/login-throttle';
import { SESSION_STORE, createInMemorySessionStore } from '../src/auth/session-store';
import { CLIENTE_DB, type NamedDatabase } from '../src/database/database.tokens';
import { applyAuthFlowsMigration, cleanupAuthFlows } from './support/auth-flows-fixture';
import { loadB2Env } from './support/b2-gate';
import { applyClienteMigration } from './support/migrate';
import { configureEnv, createTestApp } from './support/setup';

const PREFIX = `recovery-${randomUUID().slice(0, 8)}`;
const PASSWORD = 'senha-com-15-ok';

describe('auth-flows — solicitação 202 uniforme e porta de entrega (RF-03)', () => {
  let app: INestApplication;
  let pool: Pool;
  let named: NamedDatabase;
  let delivery: DeliveryPort;

  beforeAll(async () => {
    configureEnv();
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
    pool = new Pool({ connectionString: b2.CLIENTE_DATABASE_URL });
    await applyClienteMigration(pool);
    await applyAuthFlowsMigration(pool);
    for (const suffix of ['conta', 'outra']) {
      const sub = `${PREFIX}-${suffix}`;
      const hash = await hashPassword(PASSWORD);
      await withClienteAppRole(pool, sub, async (client) => {
        await client.query(
          'INSERT INTO cliente.credenciais (sub, email, password_hash, role) VALUES ($1, $2, $3, $4)',
          [sub, `${sub}@example.test`, hash, 'admin'],
        );
      });
    }
    delivery = { deliver: vi.fn(async () => undefined) };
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
      { token: LOGIN_THROTTLE, value: createLoginThrottle() },
    ]);
  });

  afterAll(async () => {
    await app?.close();
    await cleanupAuthFlows(pool, PREFIX);
    await pool.end();
  });

  function requestRecovery(email: string) {
    return request(app.getHttpServer()).post('/auth/recovery/request').send({ email });
  }

  it('whenKnownAndUnknownEmail_then202BodyIdenticalWithoutToken', async () => {
    const known = `${PREFIX}-conta@example.test`;
    const unknown = `${PREFIX}-inexistente@example.test`;
    const first = await requestRecovery(known).expect(202);
    const second = await requestRecovery(unknown).expect(202);
    expect(first.body).toEqual({ version: 'v1', data: { accepted: true } });
    expect(second.body).toEqual(first.body);
    for (const response of [first, second]) {
      expect(JSON.stringify(response.body)).not.toMatch(/token|intentId|expiraEm/);
    }
    expect(delivery.deliver).toHaveBeenCalledTimes(2);
  });

  it('whenTokenStored_thenOnlySha256HashAnd15MinuteTtl', async () => {
    const email = `${PREFIX}-conta@example.test`;
    const calls = vi.mocked(delivery.deliver).mock.calls;
    const link = String(calls[0][0].link);
    const token = new URL(`https://local.test${link}`).searchParams.get('token');
    expect(token).toBeTruthy();
    expect(token?.split('.')).toHaveLength(1);
    const hash = await pool.query(
      `SELECT r.token_hash, r.estado, r.expira_em, i.origem, i.sub
       FROM cliente.auth_recovery_tokens r
       JOIN cliente.auth_password_intents i ON i.intent_id = r.intent_id
       WHERE i.sub LIKE $1 ORDER BY r.expira_em DESC LIMIT 1`,
      [`${PREFIX}%`],
    );
    expect(hash.rowCount).toBe(1);
    expect(hash.rows[0].token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash.rows[0].token_hash).not.toBe(token);
    expect(hash.rows[0].estado).toBe('ativo');
    expect(hash.rows[0].origem).toBe('recuperacao');
    const ttlMs = new Date(hash.rows[0].expira_em).getTime() - Date.now();
    expect(ttlMs).toBeGreaterThan(0);
    expect(ttlMs).toBeLessThanOrEqual(15 * 60 * 1000);
    const clear = await pool.query(
      'SELECT 1 FROM cliente.auth_recovery_tokens WHERE token_hash = $1',
      [token],
    );
    expect(clear.rowCount).toBe(0);
  });

  it('whenExtraOwnerFieldOrInvalidEmail_then400NamedField', async () => {
    const injected = await request(app.getHttpServer())
      .post('/auth/recovery/request')
      .send({ email: `${PREFIX}@example.test`, user_id: 'outro' })
      .expect(400);
    expect(injected.body.field).toBe('user_id');
    const invalid = await requestRecovery('nao-e-email').expect(400);
    expect(invalid.body.field).toBe('email');
  });

  it('whenHarnessAdapterDelivers_thenOneLinkArtifactIsRecorded', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'auth-flows-delivery-'));
    try {
      const adapter = new HarnessDeliveryAdapter(dir);
      await adapter.deliver({ email: `${PREFIX}@example.test`, link: '/definir-senha?token=opaco' });
      const written = readFileSync(path.join(dir, HARNESS_LINK_FILE), 'utf8');
      expect(written.split('\n').filter(Boolean)).toHaveLength(1);
      expect(written).toContain('/definir-senha?token=opaco');
      expect(HARNESS_LINK_FILE).toBe('auth-recovery-links.jsonl');
      const target = HarnessDeliveryAdapter.defaultTarget();
      expect(path.basename(target)).toBe(HARNESS_LINK_FILE);
      expect(path.dirname(target)).toBe(smokeArtifactDirectory());
      expect(path.dirname(target)).not.toBe(path.resolve(process.cwd(), '..', 'harness'));
      expect(AUTH_FLOWS_SMOKE_DIR).toBe('AUTH_FLOWS_SMOKE_DIR');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('whenVersionedArtifactRead_thenOnlyPlaceholderIsCommitted', () => {
    const versioned = readFileSync(
      path.resolve(process.cwd(), '..', 'harness', HARNESS_LINK_FILE),
      'utf8',
    );
    const lines = versioned.split('\n').filter(Boolean);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('<PLACEHOLDER_TOKEN>');
    expect(lines[0]).not.toMatch(/[A-Za-z0-9_-]{32,}/);
  });

  it('whenSixthRequestPerIp_then429WithFieldAndRetryAfter', async () => {
    const isolated = await createTestApp(AppModule, CLIENTE_DB, named, [
      { token: SESSION_STORE, value: createInMemorySessionStore() },
      { token: DELIVERY_PORT, value: delivery },
      { token: LOGIN_THROTTLE, value: createLoginThrottle() },
    ]);
    try {
      const server = isolated.getHttpServer();
      const body = { email: `${PREFIX}-throttle@example.test` };
      for (let attempt = 0; attempt < 5; attempt += 1) {
        await request(server).post('/auth/recovery/request').send(body).expect(202);
      }
      const blocked = await request(server).post('/auth/recovery/request').send(body).expect(429);
      expect(blocked.body.field).toBe('email');
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    } finally {
      await isolated.close();
    }
  });
});
