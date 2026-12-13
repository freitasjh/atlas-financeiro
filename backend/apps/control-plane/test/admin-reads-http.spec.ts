import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { AppModule } from '../src/app.module';
import { ADMIN_READ_REPOSITORY } from '../src/admin-reads/adapters/tokens';
import type { AdminReadRepository } from '../src/admin-reads/domain/ports';
import { AdminReadError } from '../src/admin-reads/domain/errors';
import { SESSION_STORE, createInMemorySessionStore } from '../src/auth/session-store';
import { CONTROL_PLANE_DB } from '../src/database/database.tokens';
import { configureEnv, createTestApp, signToken, type TestEnv } from './support/setup';

const ADMIN = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const TENANT = '33333333-3333-4333-8333-333333333333';
const USER = '44444444-4444-4444-8444-444444444444';
const NOW = '2026-01-01T00:00:00.000Z';

class FakeRepository implements AdminReadRepository {
  calls = 0;
  failWith: AdminReadError | undefined;

  private hit<T>(value: T): T {
    this.calls += 1;
    if (this.failWith) throw this.failWith;
    return value;
  }

  async listTenants() {
    return this.hit([
      {
        id: TENANT, kind: 'pj', cpf: null, cnpj: '11222333000181', razao_social: 'Empresa',
        nome_fantasia: null, plan_id: 'pro', subscription_status: 'active',
        created_at: NOW, owner_user_id: USER,
      },
    ]);
  }
  async countTenants() { return this.hit(1); }
  async getTenant() {
    return this.hit([
      {
        id: TENANT, kind: 'pf', document: '12345678901', razao_social: 'Pessoa',
        nome_fantasia: null, plan_id: 'pro', subscription_status: 'trial', created_at: NOW,
      },
    ]);
  }
  async listMembers() { return this.hit([{ user_id: USER, role: 'owner', created_at: NOW }]); }
  async listAuditPage() {
    return this.hit([
      {
        id: USER, actor_id: USER, target_id: null, tenant_id: TENANT, action: 'other',
        from_value: null, to_value: null, reason: 'internal_admin_read', at: NOW,
      },
    ]);
  }
  async getTenantBilling() {
    return this.hit({
      subscription: {
        plan_slug: 'pro', status: 'active', trial_ends_at: null, billing_day: 10,
        period_start: NOW, period_end: NOW, past_due_since: null, pending_plan_slug: null,
        pending_plan_at: null, cancel_at_period_end: false, created_at: NOW, updated_at: NOW,
      },
      invoices: { total: 0, items: [] },
      usage: null,
    });
  }
  async getTenantUsage() { return this.hit([{ resource: 'members', used: 1, limit_max: 10 }]); }
  async listTenantSwitches() {
    return this.hit([
      { actor_id: USER, from_tenant_id: TENANT, to_tenant_id: USER, switched_at: NOW, source: 'switch' },
    ]);
  }
  async usageSeries() { return this.hit([{ competencia: '2026-01-01', tenant_id: TENANT, events: 2 }]); }
  async mrrSummary() {
    return this.hit({
      competencia: '2026-01-01', mrr_cents: 100, active_count: 1,
      past_due_count: 0, overdue_cents: 0, overdue_count: 0,
    });
  }
  async listPendingInvites() {
    return this.hit([
      { invited_user_id: USER, requested_at: NOW, age_hours: 1, state: 'invite-pending' },
    ]);
  }
  async tenantOnboardingState() {
    return this.hit([{ tenant_id: TENANT, state: 'onboarding-complete', missing: [] }]);
  }
  async inviteQuota() { return this.hit(20); }
}

const ROUTES = [
  '/admin/reads/tenants',
  '/admin/reads/tenants/count',
  `/admin/reads/tenants/${TENANT}`,
  `/admin/reads/tenants/${TENANT}/members`,
  '/admin/reads/audit',
  `/admin/reads/tenants/${TENANT}/billing`,
  `/admin/reads/tenants/${TENANT}/usage`,
  '/admin/reads/tenant-switches',
  '/admin/reads/usage-series',
  '/admin/reads/mrr-summary',
  '/admin/reads/pending-invites',
  `/admin/reads/tenants/${TENANT}/onboarding-state`,
  '/admin/reads/invite-quota',
];

describe('admin-reads HTTP: 13 rotas, 2 donos e erros nomeados (RF-04/RF-09)', () => {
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
        { token: ADMIN_READ_REPOSITORY, value: repo },
      ],
    );
  });

  afterAll(async () => {
    await app?.close();
  });

  const adminToken = () => signToken(env, { sub: ADMIN, role: 'super_admin', mfa: true });
  const otherToken = () => signToken(env, { sub: OTHER, role: 'operator', mfa: false });
  const pendingToken = () => signToken(env, { sub: ADMIN, role: 'super_admin', mfa: false });

  it('whenSuperAdminWithMfa_then200OnAll13RoutesWithV1Envelope', async () => {
    const server = app.getHttpServer();
    for (const route of ROUTES) {
      const response = await request(server)
        .get(route)
        .set('Authorization', `Bearer ${adminToken()}`)
        .expect(200);
      expect(response.body.version, route).toBe('v1');
      expect(response.body, route).toHaveProperty('data');
      expect(JSON.stringify(response.body), route).not.toMatch(/auth\.uid|is_admin/);
    }
    expect(repo.calls).toBeGreaterThanOrEqual(13);
  });

  it('whenNonAdmin_then403OperatorNotAdminOnAllRoutesAndRepoUntouched', async () => {
    const server = app.getHttpServer();
    const before = repo.calls;
    for (const route of ROUTES) {
      const response = await request(server)
        .get(route)
        .set('Authorization', `Bearer ${otherToken()}`)
        .expect(403);
      expect(response.body, route).toEqual({ version: 'v1', error: 'operator-not-admin' });
    }
    expect(repo.calls).toBe(before);
  });

  it('whenMfaPending_then403OperatorMfaRequiredAndRepoUntouched', async () => {
    const server = app.getHttpServer();
    const before = repo.calls;
    for (const route of ROUTES) {
      const response = await request(server)
        .get(route)
        .set('Authorization', `Bearer ${pendingToken()}`)
        .expect(403);
      expect(response.body, route).toEqual({ version: 'v1', error: 'operator-mfa-required' });
    }
    expect(repo.calls).toBe(before);
  });

  it('whenNoBearer_then401OperatorUnauthenticated', async () => {
    const server = app.getHttpServer();
    const response = await request(server).get('/admin/reads/tenants').expect(401);
    expect(response.body).toEqual({ version: 'v1', error: 'operator-unauthenticated' });
    const invalid = await request(server)
      .get('/admin/reads/tenants')
      .set('Authorization', 'Bearer invalido')
      .expect(401);
    expect(invalid.body).toEqual({ version: 'v1', error: 'operator-unauthenticated' });
  });

  it('whenOwnerFieldInQuery_then400NamingFieldAndRepoUntouched', async () => {
    const server = app.getHttpServer();
    const before = repo.calls;
    for (const field of ['user_id', 'sub', 'role']) {
      const response = await request(server)
        .get(`/admin/reads/tenants?${field}=x`)
        .set('Authorization', `Bearer ${adminToken()}`)
        .expect(400);
      expect(response.body.error, field).toBe('admin-read-invalid-request');
      expect(response.body.field, field).toBe(field);
    }
    expect(repo.calls).toBe(before);
  });

  it('whenWhitelistInvalid_then400NamedWithoutPii', async () => {
    const server = app.getHttpServer();
    const cases: Array<[string, string]> = [
      ['/admin/reads/tenants?sort=bogus', 'tenant-sort-invalid'],
      ['/admin/reads/tenants?status=bogus', 'tenant-status-invalid'],
      ['/admin/reads/audit?action=bogus', 'tenant-audit-action-invalid'],
      ['/admin/reads/usage-series?from=2026-06-01&to=2026-01-01', 'usage-range-invalid'],
    ];
    for (const [route, code] of cases) {
      const response = await request(server)
        .get(route)
        .set('Authorization', `Bearer ${adminToken()}`)
        .expect(400);
      expect(response.body, route).toEqual({ version: 'v1', error: code });
      expect(JSON.stringify(response.body), route).not.toContain('bogus');
    }
  });

  it('whenDomainError_thenNamedStatusWithoutEchoingTenantId', async () => {
    const server = app.getHttpServer();
    repo.failWith = new AdminReadError('tenant-not-found', 404);
    try {
      const response = await request(server)
        .get(`/admin/reads/tenants/${TENANT}`)
        .set('Authorization', `Bearer ${adminToken()}`)
        .expect(404);
      expect(response.body).toEqual({ version: 'v1', error: 'tenant-not-found' });
      expect(JSON.stringify(response.body)).not.toContain(TENANT);

      repo.failWith = new AdminReadError('plan-limits-missing', 500);
      const plan = await request(server)
        .get(`/admin/reads/tenants/${TENANT}/usage`)
        .set('Authorization', `Bearer ${adminToken()}`)
        .expect(500);
      expect(plan.body).toEqual({ version: 'v1', error: 'plan-limits-missing' });

      repo.failWith = new AdminReadError('admin-read-overflow', 500);
      const overflow = await request(server)
        .get('/admin/reads/tenants/count')
        .set('Authorization', `Bearer ${adminToken()}`)
        .expect(500);
      expect(overflow.body).toEqual({ version: 'v1', error: 'admin-read-overflow' });
    } finally {
      repo.failWith = undefined;
    }
  });
});
