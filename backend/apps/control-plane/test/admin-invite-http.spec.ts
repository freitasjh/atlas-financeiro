import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { AppModule } from '../src/app.module';
import { ADMIN_INVITE_REPOSITORY, ADMIN_AUTH_PORT } from '../src/admin-invites/adapters/tokens';
import type { AdminInviteRepository } from '../src/admin-invites/domain/ports';
import { AdminInviteError, AuthUserNotFoundError } from '../src/admin-invites/domain/errors';
import { SESSION_STORE, createInMemorySessionStore } from '../src/auth/session-store';
import { CONTROL_PLANE_DB } from '../src/database/database.tokens';
import { configureEnv, createTestApp, signToken, type TestEnv } from './support/setup';

const ADMIN = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const TARGET = '33333333-3333-4333-8333-333333333333';
const EMAIL = 'convite.http@example.test';

class FakeRepository implements AdminInviteRepository {
  resolved: string | null = null;
  quota = 20;
  recordResult: 'recorded' | 'noop' = 'recorded';
  recordError: unknown = null;
  cancelOutcome: 'canceled' | 'continued' | 'none' = 'canceled';
  calls: string[] = [];
  actors: string[] = [];

  async resolveEmail(): Promise<string | null> { this.calls.push('resolve'); return this.resolved; }
  async remainingQuota(actor: string): Promise<number> { this.calls.push('quota'); this.actors.push(actor); return this.quota; }
  async recordInvite(actor: string): Promise<'recorded' | 'noop'> {
    this.calls.push('record'); this.actors.push(actor);
    if (this.recordError) throw this.recordError;
    return this.recordResult;
  }
  async cancelInvite(actor: string): Promise<'canceled' | 'continued' | 'none'> {
    this.calls.push('cancel'); this.actors.push(actor);
    return this.cancelOutcome;
  }
}

class FakeAuthPort {
  inviteCalls = 0;
  deleteCalls: string[] = [];
  inviteError: unknown = null;
  deleteError: unknown = null;
  invitedId = TARGET;

  async inviteUserByEmail(): Promise<string> {
    this.inviteCalls += 1;
    if (this.inviteError) throw this.inviteError;
    return this.invitedId;
  }
  async deleteUser(userId: string): Promise<void> {
    this.deleteCalls.push(userId);
    if (this.deleteError) throw this.deleteError;
  }
}

describe('admin-invites HTTP: rotas, guarda, throttle pré-auth e erros nomeados (RF-08..RF-11)', () => {
  let app: INestApplication;
  let env: TestEnv;
  let repo: FakeRepository;
  let auth: FakeAuthPort;
  let ipSeq = 0;
  const freshIp = () => `198.51.100.${(ipSeq += 1)}`;

  const adminToken = () => signToken(env, { sub: ADMIN, role: 'super_admin', mfa: true });
  const otherToken = () => signToken(env, { sub: OTHER, role: 'operator', mfa: false });
  const pendingToken = () => signToken(env, { sub: ADMIN, role: 'super_admin', mfa: false });
  const invite = (token?: string, ip = freshIp()) => {
    let req = request(app.getHttpServer()).post('/admin/writes/invites').set('X-Forwarded-For', ip);
    if (token) req = req.set('Authorization', `Bearer ${token}`);
    return req.send({ email: EMAIL });
  };
  const deletion = (token?: string, ip = freshIp()) => {
    let req = request(app.getHttpServer()).delete(`/admin/writes/invites/${TARGET}`).set('X-Forwarded-For', ip);
    if (token) req = req.set('Authorization', `Bearer ${token}`);
    return req;
  };

  beforeAll(async () => {
    env = configureEnv();
    const sessions = createInMemorySessionStore();
    sessions.enrollMfa(ADMIN);
    sessions.enrollMfa(OTHER);
    repo = new FakeRepository();
    auth = new FakeAuthPort();
    app = await createTestApp(
      AppModule,
      CONTROL_PLANE_DB,
      { token: CONTROL_PLANE_DB, schema: 'control_plane', role: 'control_plane_app_role', probe: vi.fn(async () => true), pool: { connect: vi.fn() } },
      [
        { token: SESSION_STORE, value: sessions },
        { token: ADMIN_INVITE_REPOSITORY, value: repo },
        { token: ADMIN_AUTH_PORT, value: auth },
      ],
    );
  });

  afterAll(async () => { await app?.close(); });

  function reset() {
    repo.resolved = null; repo.quota = 20; repo.recordResult = 'recorded';
    repo.recordError = null; repo.cancelOutcome = 'canceled';
    repo.calls = []; repo.actors = [];
    auth.inviteCalls = 0; auth.deleteCalls = []; auth.inviteError = null; auth.deleteError = null;
  }

  it('whenNewEmail_then200InvitedViaPortAndRecordWithPrincipalActor', async () => {
    reset();
    const response = await invite(adminToken()).expect(200);
    expect(response.body).toEqual({ version: 'v1', data: { userId: TARGET, state: 'invited' } });
    expect(auth.inviteCalls).toBe(1);
    expect(repo.calls).toEqual(['resolve', 'quota', 'record']);
    expect(repo.actors.every((a) => a === ADMIN)).toBe(true);
  });

  it('whenExistingEmail_then200ExistingWithoutSecondInvite', async () => {
    reset();
    repo.resolved = TARGET;
    const response = await invite(adminToken()).expect(200);
    expect(response.body).toEqual({ version: 'v1', data: { userId: TARGET, state: 'existing' } });
    expect(auth.inviteCalls).toBe(0);
    expect(repo.calls).toEqual(['resolve', 'record']);
  });

  it('whenQuotaExhaustedForNewEmail_then429RetryAfterAndNoInviteNoRecord', async () => {
    reset();
    repo.quota = 0;
    const response = await invite(adminToken()).expect(429);
    expect(response.body).toEqual({ version: 'v1', error: 'invite-rate-limited' });
    expect(response.headers['retry-after']).toBe('60');
    expect(auth.inviteCalls).toBe(0);
    expect(repo.calls).not.toContain('record');
  });

  it('whenRecordRateLimited_then429RetryAfterAndCreatedOrphanCompensated', async () => {
    reset();
    repo.recordError = new AdminInviteError('invite-rate-limited', 429, undefined, 60);
    const response = await invite(adminToken()).expect(429);
    expect(response.body).toEqual({ version: 'v1', error: 'invite-rate-limited' });
    expect(response.headers['retry-after']).toBe('60');
    expect(auth.deleteCalls).toEqual([TARGET]);
  });

  it('whenRecordFailsAfterCreate_thenCompensatesCreatedOnly500WithoutEmailEcho', async () => {
    reset();
    repo.recordError = new Error(`record exploded for ${EMAIL}`);
    const response = await invite(adminToken()).expect(500);
    expect(response.body).toEqual({ version: 'v1', error: 'admin-invite-failed' });
    expect(JSON.stringify(response.body)).not.toContain(EMAIL);
    expect(auth.deleteCalls).toEqual([TARGET]);
    // pré-existente jamais é compensado
    reset();
    repo.resolved = TARGET;
    repo.recordError = new Error('record exploded');
    await invite(adminToken()).expect(500);
    expect(auth.deleteCalls).toEqual([]);
  });

  it('whenProviderInviteFails_then502NamedWithoutProviderDetailOrEmail', async () => {
    reset();
    auth.inviteError = new Error(`provider 500 user=${EMAIL} secret-leak`);
    const response = await invite(adminToken()).expect(502);
    expect(response.body).toEqual({ version: 'v1', error: 'admin-invite-failed' });
    expect(JSON.stringify(response.body)).not.toContain(EMAIL);
    expect(JSON.stringify(response.body)).not.toContain('secret-leak');
    expect(repo.calls).not.toContain('record');
  });

  it('whenDeletePending_then200OkAfterCancelAndAuthDelete', async () => {
    reset();
    const response = await deletion(adminToken()).expect(200);
    expect(response.body).toEqual({ version: 'v1', data: { ok: true } });
    expect(repo.calls).toEqual(['cancel']);
    expect(auth.deleteCalls).toEqual([TARGET]);
  });

  it('whenDeleteContinuedAfterPartialCancel_then200WithoutSecondTrailCall', async () => {
    reset();
    repo.cancelOutcome = 'continued';
    await deletion(adminToken()).expect(200);
    expect(repo.calls).toEqual(['cancel']);
    expect(auth.deleteCalls).toEqual([TARGET]);
  });

  it('whenDeleteWithoutPendingNorContinuation_then500AndAuthUntouched', async () => {
    reset();
    repo.cancelOutcome = 'none';
    const response = await deletion(adminToken()).expect(500);
    expect(response.body).toEqual({ version: 'v1', error: 'admin-invite-failed' });
    expect(auth.deleteCalls).toEqual([]);
  });

  it('whenDeleteLinked_then409NamedAndAuthUntouched', async () => {
    reset();
    repo.cancelOutcome = 'canceled';
    const original = repo.cancelInvite.bind(repo);
    repo.cancelInvite = async () => { throw new AdminInviteError('invite-not-pending', 409); };
    try {
      const response = await deletion(adminToken()).expect(409);
      expect(response.body).toEqual({ version: 'v1', error: 'invite-not-pending' });
      expect(auth.deleteCalls).toEqual([]);
    } finally { repo.cancelInvite = original; }
  });

  it('whenAuthUserAbsentOnDelete_then200Idempotent', async () => {
    reset();
    auth.deleteError = new AuthUserNotFoundError();
    await deletion(adminToken()).expect(200);
    expect(auth.deleteCalls).toEqual([TARGET]);
  });

  it('whenAuthDeleteFails_then500Named', async () => {
    reset();
    auth.deleteError = new Error(`delete exploded ${EMAIL}`);
    const response = await deletion(adminToken()).expect(500);
    expect(response.body).toEqual({ version: 'v1', error: 'admin-invite-failed' });
    expect(JSON.stringify(response.body)).not.toContain(EMAIL);
  });

  it('whenEleventhPostSameIp_then429PreAuthWithRetryAfterAndPortsUntouched', async () => {
    reset();
    const ip = freshIp();
    for (let i = 0; i < 10; i += 1) await invite(undefined, ip).expect(401);
    const callsBefore = repo.calls.length;
    const blocked = await invite(undefined, ip).expect(429);
    expect(blocked.body).toEqual({ version: 'v1', error: 'invite-rate-limited' });
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    expect(repo.calls.length).toBe(callsBefore);
    expect(auth.inviteCalls).toBe(0);
    // DELETE do mesmo IP nunca é throttled
    reset();
    await deletion(undefined, ip).expect(401);
  });

  it('whenSecondOwnerOrMfaPending_then403NamedAndZeroPortCalls', async () => {
    reset();
    const notAdmin = await invite(otherToken()).expect(403);
    expect(notAdmin.body).toEqual({ version: 'v1', error: 'operator-not-admin' });
    const pending = await invite(pendingToken()).expect(403);
    expect(pending.body).toEqual({ version: 'v1', error: 'operator-mfa-required' });
    const delNotAdmin = await deletion(otherToken()).expect(403);
    expect(delNotAdmin.body).toEqual({ version: 'v1', error: 'operator-not-admin' });
    const delPending = await deletion(pendingToken()).expect(403);
    expect(delPending.body).toEqual({ version: 'v1', error: 'operator-mfa-required' });
    expect(repo.calls).toEqual([]);
    expect(auth.inviteCalls).toBe(0);
    expect(auth.deleteCalls).toEqual([]);
  });

  it('whenNoBearer_then401NamedOnBothRoutes', async () => {
    reset();
    expect((await invite(undefined)).body).toEqual({ version: 'v1', error: 'operator-unauthenticated' });
    expect((await deletion(undefined)).body).toEqual({ version: 'v1', error: 'operator-unauthenticated' });
    expect(repo.calls).toEqual([]);
  });

  it('whenForbiddenFieldOrMalformedTarget_then400NamingFieldAndZeroCalls', async () => {
    reset();
    for (const field of ['user_id', 'sub', 'p_actor', 'tenant_id']) {
      const response = await request(app.getHttpServer())
        .post('/admin/writes/invites')
        .set('Authorization', `Bearer ${adminToken()}`)
        .set('X-Forwarded-For', freshIp())
        .send({ email: EMAIL, [field]: 'x' })
        .expect(400);
      expect(response.body, field).toEqual({ version: 'v1', error: 'admin-invite-invalid-request', field });
    }
    const badEmail = await request(app.getHttpServer())
      .post('/admin/writes/invites')
      .set('Authorization', `Bearer ${adminToken()}`)
      .set('X-Forwarded-For', freshIp())
      .send({ email: 'invalido' })
      .expect(400);
    expect(badEmail.body).toEqual({ version: 'v1', error: 'admin-invite-invalid-request', field: 'email' });
    const badId = await request(app.getHttpServer())
      .delete('/admin/writes/invites/nao-e-uuid')
      .set('Authorization', `Bearer ${adminToken()}`)
      .set('X-Forwarded-For', freshIp())
      .expect(400);
    expect(badId.body).toEqual({ version: 'v1', error: 'admin-invite-invalid-request', field: 'userId' });
    expect(repo.calls).toEqual([]);
    expect(auth.inviteCalls).toBe(0);
    expect(auth.deleteCalls).toEqual([]);
  });
});
