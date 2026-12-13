import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { Pool, type PoolConfig } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { adminCountTenantsEnvelope, adminListTenantsEnvelope } from '@shared/v1';
import { AppModule } from '../src/app.module';
import { SESSION_STORE, createInMemorySessionStore } from '../src/auth/session-store';
import { CONTROL_PLANE_DB } from '../src/database/database.tokens';
import { configureEnv, createTestApp, signToken, type TestEnv } from './support/setup';

/**
 * IT contra Postgres real: catálogo `public.*` do Supabase local
 * (127.0.0.1:55322). Regressão do smoke: parâmetros `null` sem cast geravam
 * 500 "could not determine data type of parameter $n" em 5 rotas; o pool
 * fake não reproduz inferência de tipos do Postgres — só este IT prova.
 *
 * Fixture local (idempotente, somente neste banco de dev): garante o papel
 * `control_plane_app_role` e grants mínimos de leitura + INSERT na trilha.
 * Nada de produção. Para pular em máquina sem Supabase local:
 * `ADMIN_READS_IT=0 npm run test:run` ou `ADMIN_READS_TEST_DATABASE_URL=...`.
 */
const IT_ENABLED = process.env.ADMIN_READS_IT !== '0';

function testPoolConfig(): PoolConfig {
  const url = process.env.ADMIN_READS_TEST_DATABASE_URL;
  if (url) return { connectionString: url };
  return {
    host: process.env.ADMIN_READS_TEST_DB_HOST ?? '127.0.0.1',
    port: Number(process.env.ADMIN_READS_TEST_DB_PORT ?? 55322),
    user: process.env.ADMIN_READS_TEST_DB_USER ?? 'postgres',
    password: process.env.ADMIN_READS_TEST_DB_PASSWORD ?? 'postgres',
    database: process.env.ADMIN_READS_TEST_DB_NAME ?? 'postgres',
  };
}

const GRANT_TABLES = [
  'public.tenants', 'public.tenant_members', 'public.admin_audit',
  'public.tenant_subscriptions', 'public.tenant_invoices', 'public.plan_limits',
  'public.plan_catalog', 'public.transactions', 'public.accounts',
  'public.credit_cards', 'public.budgets', 'public.tenant_switches',
  'public.usage_events', 'public.profiles', 'public.contract_acceptances',
  'auth.users',
];

describe.skipIf(!IT_ENABLED)('admin-reads HTTP contra Postgres real (cast de parâmetros)', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;
  let token: string;
  let actor = '';
  let tenant = '';

  beforeAll(async () => {
    env = configureEnv();
    pool = new Pool(testPoolConfig());
    await pool.query("SELECT to_regclass('public.tenants')");
    await pool.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'control_plane_app_role') THEN
          CREATE ROLE control_plane_app_role NOLOGIN;
        END IF;
      END
      $$`);
    await pool.query('GRANT USAGE ON SCHEMA public, auth TO control_plane_app_role');
    await pool.query(
      `GRANT SELECT ON ${GRANT_TABLES.filter((t) => !t.startsWith('auth.')).join(', ')} TO control_plane_app_role`,
    );
    await pool.query('GRANT SELECT ON auth.users TO control_plane_app_role');
    await pool.query('GRANT INSERT, SELECT ON public.admin_audit TO control_plane_app_role');

    const user = await pool.query<{ id: string }>('SELECT id FROM auth.users ORDER BY id LIMIT 1');
    const row = await pool.query<{ id: string }>('SELECT id FROM public.tenants ORDER BY id LIMIT 1');
    actor = String(user.rows[0]!.id);
    tenant = String(row.rows[0]!.id);

    const sessions = createInMemorySessionStore();
    sessions.enrollMfa(actor);
    app = await createTestApp(
      AppModule,
      CONTROL_PLANE_DB,
      {
        token: CONTROL_PLANE_DB,
        schema: 'control_plane',
        role: 'control_plane_app_role',
        url: '',
        pool,
        probe: vi.fn(async () => true),
      },
      [{ token: SESSION_STORE, value: sessions }],
    );
    token = signToken(env, { sub: actor, role: 'super_admin', mfa: true });
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    if (pool) {
      if (actor && tenant) {
        await pool.query(
          `DELETE FROM public.admin_audit
           WHERE actor_id = $1 AND tenant_id = $2 AND reason = 'internal_admin_read'`,
          [actor, tenant],
        );
      }
      await pool.end();
    }
  });

  const auth = () => ({ Authorization: `Bearer ${token}` });

  const formerly500NoParams = [
    '/admin/reads/tenants',
    '/admin/reads/tenants/count',
    '/admin/reads/audit',
    '/admin/reads/tenant-switches',
    '/admin/reads/usage-series',
  ];

  it('whenFiveFormerly500RoutesWithoutParams_then200OnRealPostgres', async () => {
    const server = app.getHttpServer();
    for (const route of formerly500NoParams) {
      const response = await request(server).get(route).set(auth()).expect(200);
      expect(response.body.version, route).toBe('v1');
      expect(response.body, route).toHaveProperty('data');
    }
    const list = await request(server).get('/admin/reads/tenants').set(auth()).expect(200);
    expect(adminListTenantsEnvelope.safeParse(list.body).success).toBe(true);
    const count = await request(server).get('/admin/reads/tenants/count').set(auth()).expect(200);
    expect(adminCountTenantsEnvelope.safeParse(count.body).success).toBe(true);
    expect(typeof count.body.data).toBe('number');
  }, 30_000);

  it('whenFiveFormerly500RoutesWithParamsAndClamps_then200OnRealPostgres', async () => {
    const server = app.getHttpServer();
    const routes = [
      '/admin/reads/tenants?search=&status=active&sort=created_at&dir=desc&limit=500&offset=-1',
      '/admin/reads/tenants?search=zzz&status=trial',
      '/admin/reads/tenants/count?status=active',
      `/admin/reads/audit?tenant=${tenant}&action=other&limit=0&offset=-3`,
      `/admin/reads/tenant-switches?tenant=${tenant}&limit=999&offset=0`,
      `/admin/reads/usage-series?tenant=${tenant}`,
      '/admin/reads/usage-series?from=2026-01-01&to=2026-03-01',
    ];
    for (const route of routes) {
      const response = await request(server).get(route).set(auth()).expect(200);
      expect(response.body.version, route).toBe('v1');
    }
  }, 30_000);

  it('whenWhitelistRangeInvalid_then400NamedOnRealPostgres', async () => {
    const server = app.getHttpServer();
    const sort = await request(server)
      .get('/admin/reads/tenants?sort=bogus')
      .set(auth())
      .expect(400);
    expect(sort.body).toEqual({ version: 'v1', error: 'tenant-sort-invalid' });
    const range = await request(server)
      .get('/admin/reads/usage-series?from=2026-06-01&to=2026-01-01')
      .set(auth())
      .expect(400);
    expect(range.body).toEqual({ version: 'v1', error: 'usage-range-invalid' });
  }, 30_000);

  it('whenSpotCheckingRemainingEightRoutes_then200AndAuditTrailWritten', async () => {
    const server = app.getHttpServer();
    const routes = [
      `/admin/reads/tenants/${tenant}`,
      `/admin/reads/tenants/${tenant}/members`,
      `/admin/reads/tenants/${tenant}/billing`,
      `/admin/reads/tenants/${tenant}/usage`,
      '/admin/reads/pending-invites?limit=5',
      '/admin/reads/mrr-summary',
      `/admin/reads/tenants/${tenant}/onboarding-state`,
      '/admin/reads/invite-quota',
    ];
    for (const route of routes) {
      const response = await request(server).get(route).set(auth()).expect(200);
      expect(response.body.version, route).toBe('v1');
      expect(response.body, route).toHaveProperty('data');
    }

    const usage = await request(server)
      .get(`/admin/reads/tenants/${tenant}/usage`)
      .set(auth())
      .expect(200);
    expect(usage.body.data).toHaveLength(5);

    const trail = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM public.admin_audit
       WHERE actor_id = $1 AND tenant_id = $2 AND reason = 'internal_admin_read'`,
      [actor, tenant],
    );
    expect(Number(trail.rows[0]!.n)).toBeGreaterThanOrEqual(3);
  }, 30_000);

  it('whenTenantNotFound_then404NamedOnRealPostgres', async () => {
    const server = app.getHttpServer();
    const missing = randomUUID();
    const response = await request(server)
      .get(`/admin/reads/tenants/${missing}`)
      .set(auth())
      .expect(404);
    expect(response.body).toEqual({ version: 'v1', error: 'tenant-not-found' });
    expect(JSON.stringify(response.body)).not.toContain(missing);
  }, 30_000);
});
