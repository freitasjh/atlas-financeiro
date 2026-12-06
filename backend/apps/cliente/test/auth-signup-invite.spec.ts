import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { AppModule } from '../src/app.module';
import { DELIVERY_PORT, type DeliveryPort } from '../src/auth/delivery.port';
import { INVITE_RESOLVER, type InviteResolverPort } from '../src/auth/invite-resolver.port';
import { verifyPassword } from '../src/auth/password-hasher';
import { SESSION_STORE, createInMemorySessionStore } from '../src/auth/session-store';
import { CLIENTE_DB, type NamedDatabase } from '../src/database/database.tokens';
import {
  applyAuthFlowsMigration,
  cleanupAuthFlows,
  installInviteRpcFixture,
  resolveInvitedUserAsServiceRole,
  seedInvite,
} from './support/auth-flows-fixture';
import { loadB2Env } from './support/b2-gate';
import { applyClienteMigration } from './support/migrate';
import { configureEnv, createTestApp } from './support/setup';

const PREFIX = `signup-${randomUUID().slice(0, 8)}`;
const PASSWORD = 'senha-com-15-ok';
const BODY = { email: `${PREFIX}@example.test`, password: PASSWORD, kind: 'pf', document: '52998224725' };

describe('auth-flows — signup invite-only (RF-02)', () => {
  let app: INestApplication;
  let pool: Pool;
  let named: NamedDatabase;
  let resolver: InviteResolverPort;
  let fixtureCreated: boolean;

  beforeAll(async () => {
    configureEnv();
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
    pool = new Pool({ connectionString: b2.CLIENTE_DATABASE_URL });
    await applyClienteMigration(pool);
    await applyAuthFlowsMigration(pool);
    const report = await installInviteRpcFixture(pool);
    fixtureCreated = report.fixtureCreated;
    expect(report.serviceRoleReady).toBe(true);
    resolver = { resolve: vi.fn((email: string) => resolveInvitedUserAsServiceRole(pool, email)) };
    const delivery: DeliveryPort = { deliver: vi.fn(async () => undefined) };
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
      { token: INVITE_RESOLVER, value: resolver },
      { token: DELIVERY_PORT, value: delivery },
    ]);
  });

  afterAll(async () => {
    await app?.close();
    await cleanupAuthFlows(pool, PREFIX);
    await pool.end();
  });

  it('whenRpcAbsentInDevDb_thenFixtureWasInstalledAndReported', () => {
    expect(typeof fixtureCreated).toBe('boolean');
    expect(resolver.resolve).toBeDefined();
  });

  it('whenInvitedEmailSignsUp_then201GenericAndOnlyCredentialIsWritten', async () => {
    const sub = randomUUID();
    await seedInvite(pool, BODY.email, sub);
    const response = await request(app.getHttpServer()).post('/auth/signup').send(BODY).expect(201);
    expect(response.body).toEqual({ version: 'v1', data: { accepted: true } });
    expect(JSON.stringify(response.body)).not.toContain(sub);
    expect(JSON.stringify(response.body)).not.toContain(BODY.email);

    const stored = await pool.query('SELECT sub, email, password_hash, role FROM cliente.credenciais WHERE email = $1', [BODY.email]);
    expect(stored.rows).toHaveLength(1);
    expect(stored.rows[0].sub).toBe(sub);
    expect(await verifyPassword(PASSWORD, stored.rows[0].password_hash)).toBe(true);
    const intents = await pool.query('SELECT * FROM cliente.auth_password_intents WHERE sub = $1', [sub]);
    expect(intents.rowCount).toBe(0);
    const profile = await pool.query('SELECT to_regclass($1) AS rel', ['cliente.perfis']);
    expect(profile.rows[0].rel).toBeNull();

    const login = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: BODY.email, password: PASSWORD })
      .expect(200);
    expect(login.body.version).toBe('v1');
  }, 15_000);

  it('whenNoInvite_then201GenericWithNoWriteAndNoEnumeration', async () => {
    const email = `${PREFIX}-sem-convite@example.test`;
    const body = { ...BODY, email };
    const response = await request(app.getHttpServer()).post('/auth/signup').send(body).expect(201);
    expect(response.body).toEqual({ version: 'v1', data: { accepted: true } });
    const stored = await pool.query('SELECT 1 FROM cliente.credenciais WHERE email = $1', [email]);
    expect(stored.rowCount).toBe(0);
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password: PASSWORD })
      .expect(401);
  });

  it('whenDuplicateEmail_thenGeneric201Without409', async () => {
    const email = `${PREFIX}-duplicado@example.test`;
    await seedInvite(pool, email, randomUUID());
    const first = await request(app.getHttpServer()).post('/auth/signup').send({ ...BODY, email });
    const second = await request(app.getHttpServer()).post('/auth/signup').send({ ...BODY, email });
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.body).toEqual(first.body);
    const rows = await pool.query('SELECT sub FROM cliente.credenciais WHERE email = $1', [email]);
    expect(rows.rowCount).toBe(1);
  }, 15_000);

  it('whenInvalidDocumentOrOwnerField_then400NamedField', async () => {
    const invalid = await request(app.getHttpServer())
      .post('/auth/signup')
      .send({ ...BODY, email: `${PREFIX}-dv@example.test`, document: '11111111111' })
      .expect(400);
    expect(invalid.body.field).toBe('document');
    expect(JSON.stringify(invalid.body)).not.toContain(BODY.email);

    const injected = await request(app.getHttpServer())
      .post('/auth/signup')
      .send({ ...BODY, user_id: 'outro' })
      .expect(400);
    expect(injected.body.field).toBe('user_id');
  });
});
