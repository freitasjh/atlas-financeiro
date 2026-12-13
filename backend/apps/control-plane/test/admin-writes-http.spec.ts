import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { AppModule } from '../src/app.module';
import { ADMIN_WRITE_REPOSITORY } from '../src/admin-writes/adapters/tokens';
import type { AdminWriteRepository } from '../src/admin-writes/domain/ports';
import { AdminWriteError } from '../src/admin-writes/domain/errors';
import { SESSION_STORE, createInMemorySessionStore } from '../src/auth/session-store';
import { CONTROL_PLANE_DB } from '../src/database/database.tokens';
import { configureEnv, createTestApp, signToken, type TestEnv } from './support/setup';

const ADMIN = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const TENANT = '33333333-3333-4333-8333-333333333333';
const USER = '44444444-4444-4444-8444-444444444444';

class FakeRepository implements AdminWriteRepository {
  calls = 0;
  actors: string[] = [];

  async overrideSubscription(actor: string) {
    this.calls += 1;
    this.actors.push(actor);
    return { outcome: 'rejected', reason: 'subscription-transition-invalid', plan_slug: null, status: null, invoice_id: null };
  }
  async registerQuotaOverride(actor: string) {
    this.calls += 1;
    this.actors.push(actor);
    return { registered: true as const };
  }
  async cancelInvite(actor: string) {
    this.calls += 1;
    this.actors.push(actor);
    return true;
  }
  async repairOnboarding(actor: string) {
    this.calls += 1;
    this.actors.push(actor);
    return 'onboarding-complete';
  }
}

describe('admin-writes HTTP: 4 rotas POST, 2 donos, erros nomeados (RF-05/RF-10)', () => {
  let app: INestApplication;
  let env: TestEnv;
  let repo: FakeRepository;

  beforeAll(async () => {
    env = configureEnv();
    const sessions = createInMemorySessionStore();
    sessions.enrollMfa(ADMIN);
    sessions.enrollMfa(OTHER);
    repo = new FakeRepository();
    app = await createTestApp(
      AppModule,
      CONTROL_PLANE_DB,
      {
        token: CONTROL_PLANE_DB,
        schema: 'control_plane',
        role: 'control_plane_app_role',
        probe: vi.fn(async () => true),
        pool: { connect: vi.fn() },
      },
      [
        { token: SESSION_STORE, value: sessions },
        { token: ADMIN_WRITE_REPOSITORY, value: repo },
      ],
    );
  });

  afterAll(async () => {
    await app?.close();
  });

  const adminToken = () => signToken(env, { sub: ADMIN, role: 'super_admin', mfa: true });
  const otherToken = () => signToken(env, { sub: OTHER, role: 'operator', mfa: false });
  const pendingToken = () => signToken(env, { sub: ADMIN, role: 'super_admin', mfa: false });
  const routes: Array<{ path: string; body: object }> = [
    { path: `/admin/writes/tenants/${TENANT}/subscription-override`, body: { reason: 'motivo valido' } },
    { path: `/admin/writes/tenants/${TENANT}/quota-overrides`, body: { resourceType: 'transactions', reason: 'motivo longo valido' } },
    { path: '/admin/writes/invite-cancellations', body: { targetUserId: USER } },
    { path: `/admin/writes/tenants/${TENANT}/onboarding-repair`, body: {} },
  ];

  it('whenSuperAdminWithMfa_then200OnAllFourRoutesWithV1EnvelopeAndActorFromPrincipal', async () => {
    const server = app.getHttpServer();
    for (const route of routes) {
      const response = await request(server)
        .post(route.path)
        .set('Authorization', `Bearer ${adminToken()}`)
        .send(route.body)
        .expect(200);
      expect(response.body.version, route.path).toBe('v1');
      expect(response.body, route.path).toHaveProperty('data');
    }
    // rejected do override é sucesso HTTP com outcome (nunca erro)
    const rejected = await request(server)
      .post(routes[0].path)
      .set('Authorization', `Bearer ${adminToken()}`)
      .send(routes[0].body)
      .expect(200);
    expect(rejected.body.data.outcome).toBe('rejected');
    expect(repo.actors.every((actor) => actor === ADMIN)).toBe(true);
  });

  it('whenNonAdmin_then403OperatorNotAdminOnAllRoutesAndRepoUntouched', async () => {
    const server = app.getHttpServer();
    const before = repo.calls;
    for (const route of routes) {
      const response = await request(server)
        .post(route.path)
        .set('Authorization', `Bearer ${otherToken()}`)
        .send(route.body)
        .expect(403);
      expect(response.body, route.path).toEqual({ version: 'v1', error: 'operator-not-admin' });
    }
    expect(repo.calls).toBe(before);
  });

  it('whenMfaPending_then403OperatorMfaRequiredAndRepoUntouched', async () => {
    const server = app.getHttpServer();
    const before = repo.calls;
    for (const route of routes) {
      const response = await request(server)
        .post(route.path)
        .set('Authorization', `Bearer ${pendingToken()}`)
        .send(route.body)
        .expect(403);
      expect(response.body, route.path).toEqual({ version: 'v1', error: 'operator-mfa-required' });
    }
    expect(repo.calls).toBe(before);
  });

  it('whenNoBearer_then401OperatorUnauthenticated', async () => {
    const server = app.getHttpServer();
    const response = await request(server).post(routes[2].path).send(routes[2].body).expect(401);
    expect(response.body).toEqual({ version: 'v1', error: 'operator-unauthenticated' });
  });

  it('whenOwnerFieldInBody_then400NamingFieldAndRepoUntouched', async () => {
    const server = app.getHttpServer();
    const before = repo.calls;
    for (const field of ['user_id', 'sub', 'tenant_id', 'p_actor', 'p_competencia']) {
      const response = await request(server)
        .post(routes[0].path)
        .set('Authorization', `Bearer ${adminToken()}`)
        .send({ reason: 'motivo valido', [field]: 'x' })
        .expect(400);
      expect(response.body, field).toEqual({ version: 'v1', error: 'admin-write-invalid-request', field });
    }
    const repair = await request(server)
      .post(routes[3].path)
      .set('Authorization', `Bearer ${adminToken()}`)
      .send({ p_contract_version: 'v1' })
      .expect(400);
    expect(repair.body).toEqual({ version: 'v1', error: 'admin-write-invalid-request', field: 'p_contract_version' });
    expect(repo.calls).toBe(before);
  });

  it('whenFakeRepoThrowsNamedError_thenEnvelopeNamedWithoutStack', async () => {
    const original = repo.cancelInvite.bind(repo);
    repo.cancelInvite = async () => {
      throw new AdminWriteError('invite-not-pending', 409);
    };
    try {
      const response = await request(app.getHttpServer())
        .post(routes[2].path)
        .set('Authorization', `Bearer ${adminToken()}`)
        .send(routes[2].body)
        .expect(409);
      expect(response.body).toEqual({ version: 'v1', error: 'invite-not-pending' });
      expect(JSON.stringify(response.body)).not.toContain('at ');
    } finally {
      repo.cancelInvite = original;
    }
  });
});
