import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { Pool, type PoolClient, type PoolConfig } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { AppModule } from '../src/app.module';
import { SESSION_STORE, createInMemorySessionStore } from '../src/auth/session-store';
import { CONTROL_PLANE_DB } from '../src/database/database.tokens';
import { configureEnv, createTestApp, signToken, type TestEnv } from './support/setup';

/**
 * IT contra Postgres real (Supabase local 127.0.0.1:55322): as 4 escritas com
 * concorrência, rollback e trilha por classe. Fixture LOCAL idempotente
 * (somente dev): grants mínimos de escrita + policies do papel da app —
 * espelha a migration 014. Nada de produção; E2 aberto, D-06 BLOQUEADO.
 */
const IT_ENABLED = process.env.ADMIN_WRITES_IT !== '0';

function testPoolConfig(): PoolConfig {
  const url = process.env.ADMIN_WRITES_TEST_DATABASE_URL ?? process.env.ADMIN_READS_TEST_DATABASE_URL;
  if (url) return { connectionString: url };
  return {
    host: process.env.ADMIN_WRITES_TEST_DB_HOST ?? '127.0.0.1',
    port: Number(process.env.ADMIN_WRITES_TEST_DB_PORT ?? 55322),
    user: process.env.ADMIN_WRITES_TEST_DB_USER ?? 'postgres',
    password: process.env.ADMIN_WRITES_TEST_DB_PASSWORD ?? 'postgres',
    database: process.env.ADMIN_WRITES_TEST_DB_NAME ?? 'postgres',
  };
}

const ADMIN = 'a1111111-1111-4111-8111-111111111111';
const OTHER = 'b2222222-2222-4222-8222-222222222222';

interface FixtureTenant {
  id: string;
  owner: string;
}

describe.skipIf(!IT_ENABLED)('admin-writes HTTP contra Postgres real (RF-06..RF-10)', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;
  const tenantIds = new Set<string>();
  const profileIds = new Set<string>();
  const targetIds = new Set<string>();

  async function withClient<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async function createProfile(): Promise<string> {
    const id = randomUUID();
    profileIds.add(id);
    await pool.query('INSERT INTO auth.users (id) VALUES ($1)', [id]);
    // trigger de auth.users já cria a profile; garante nos dois mundos
    await pool.query('INSERT INTO public.profiles (id) VALUES ($1) ON CONFLICT (id) DO NOTHING', [id]);
    return id;
  }

  function randomCpf(): string {
    return String(Math.floor(10000000000 + Math.random() * 89999999999));
  }

  async function createTenant(options: {
    plan: string;
    status: string;
    memberRole?: 'owner' | 'member' | 'none';
    acceptance?: boolean;
    sub?: { plan: string; status: string; period?: boolean } | null;
  }): Promise<FixtureTenant> {
    const id = randomUUID();
    const owner = await createProfile();
    tenantIds.add(id);
    await withClient(async (client) => {
      if (options.acceptance === false) {
        await client.query('ALTER TABLE public.contract_acceptances DISABLE TRIGGER contract_acceptances_immutable');
        await client.query("SET CONSTRAINTS ALL DEFERRED");
        // trigger de aceite exigido é o problema: desabilita durante a fixture
        await client.query('ALTER TABLE public.tenants DISABLE TRIGGER tenant_acceptance_required');
      }
      try {
        await client.query(
          `INSERT INTO public.tenants (id, kind, cpf, razao_social, owner_user_id, plan_id, subscription_status)
           VALUES ($1,'pf',$2,'Fixture Writes',$3,$4,$5)`,
          [id, randomCpf(), owner, options.plan, options.status === 'canceled' ? 'active' : options.status],
        );
        if (options.acceptance !== false) {
          await client.query(
            `INSERT INTO public.contract_acceptances (tenant_id, contract_version, user_id) VALUES ($1,'v1-fixture',$2)`,
            [id, owner],
          );
        }
        if (options.memberRole && options.memberRole !== 'none') {
          await client.query(
            'INSERT INTO public.tenant_members (tenant_id, user_id, role) VALUES ($1,$2,$3)',
            [id, owner, options.memberRole],
          );
        }
        if (options.sub) {
          await client.query(
            `INSERT INTO public.tenant_subscriptions
               (tenant_id, plan_slug, status, billing_day, trial_ends_at, period_start, period_end)
             VALUES ($1,$2,$3,CASE WHEN $2::text='free' THEN NULL ELSE 10 END,
               CASE WHEN $3='trial' THEN now()+interval '7 days' ELSE NULL END,
               CASE WHEN $4::boolean THEN DATE '2026-01-01' ELSE NULL END,
               CASE WHEN $4::boolean THEN DATE '2026-01-31' ELSE NULL END)`,
            [id, options.sub.plan, options.sub.status, options.sub.period ?? false],
          );
        }
        if (options.status === 'canceled') {
          // membro já inserido; agora espelha o estado cancelado como o legado o teria
          await client.query(`UPDATE public.tenants SET subscription_status='canceled' WHERE id=$1`, [id]);
        }
      } finally {
        if (options.acceptance === false) {
          await client.query('ALTER TABLE public.tenants ENABLE TRIGGER tenant_acceptance_required');
          await client.query('ALTER TABLE public.contract_acceptances ENABLE TRIGGER contract_acceptances_immutable');
        }
      }
    });
    return { id, owner };
  }

  async function auditRows(tenantIdOrTarget: string) {
    const { rows } = await pool.query(
      `SELECT actor_id, target_id, tenant_id, action, from_value, to_value, reason
       FROM public.admin_audit
       WHERE tenant_id = $1 OR target_id = $1
       ORDER BY at ASC, id ASC`,
      [tenantIdOrTarget],
    );
    return rows as Array<Record<string, string | null>>;
  }

  const adminAuth = () => ({ Authorization: `Bearer ${signToken(env, { sub: ADMIN, role: 'super_admin', mfa: true })}` });
  const otherAuth = () => ({ Authorization: `Bearer ${signToken(env, { sub: OTHER, role: 'operator', mfa: false })}` });

  beforeAll(async () => {
    env = configureEnv();
    pool = new Pool(testPoolConfig());
    await pool.query('SELECT 1');
    await pool.query("GRANT USAGE ON SCHEMA public, private TO control_plane_app_role");
    await pool.query(
      `GRANT SELECT, UPDATE, INSERT ON public.tenant_subscriptions TO control_plane_app_role`,
    );
    await pool.query('GRANT SELECT ON public.tenants, public.plan_catalog TO control_plane_app_role');
    await pool.query('GRANT SELECT, INSERT ON public.tenant_members, public.admin_audit TO control_plane_app_role');
    // espelha a 014 (least-privilege): aceite é só-leitura no v1
    await pool.query('REVOKE INSERT ON public.contract_acceptances FROM control_plane_app_role');
    await pool.query('GRANT SELECT ON public.contract_acceptances TO control_plane_app_role');
    await pool.query('GRANT SELECT, INSERT ON private.plan_quota_overrides TO control_plane_app_role');
    // espelha a 014: FOR SELECT nas tabelas de grant só-SELECT, FOR ALL nas demais
    for (const table of ['tenants', 'contract_acceptances', 'plan_catalog']) {
      await pool.query(`DROP POLICY IF EXISTS control_plane_writes_all ON public.${table}`);
      await pool.query(
        `CREATE POLICY control_plane_writes_all ON public.${table} FOR SELECT TO control_plane_app_role USING (true)`,
      );
    }
    for (const table of ['tenant_subscriptions', 'tenant_members', 'admin_audit']) {
      await pool.query(`DROP POLICY IF EXISTS control_plane_writes_all ON public.${table}`);
      await pool.query(
        `CREATE POLICY control_plane_writes_all ON public.${table} FOR ALL TO control_plane_app_role USING (true) WITH CHECK (true)`,
      );
    }
    await pool.query('DROP POLICY IF EXISTS control_plane_writes_all ON private.plan_quota_overrides');
    await pool.query(
      'CREATE POLICY control_plane_writes_all ON private.plan_quota_overrides FOR ALL TO control_plane_app_role USING (true) WITH CHECK (true)',
    );

    const sessions = createInMemorySessionStore();
    sessions.enrollMfa(ADMIN);
    sessions.enrollMfa(OTHER);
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
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    if (pool) {
      try {
        await pool.query('ALTER TABLE public.contract_acceptances DISABLE TRIGGER contract_acceptances_immutable');
        for (const id of tenantIds) {
          await pool.query('DELETE FROM private.plan_quota_overrides WHERE tenant_id = $1', [id]);
          await pool.query('DELETE FROM public.admin_audit WHERE tenant_id = $1 OR target_id = $1', [id]);
          await pool.query('DELETE FROM public.tenant_subscriptions WHERE tenant_id = $1', [id]);
          await pool.query('DELETE FROM public.tenant_members WHERE tenant_id = $1', [id]);
          await pool.query('DELETE FROM public.contract_acceptances WHERE tenant_id = $1', [id]);
          await pool.query('DELETE FROM public.tenants WHERE id = $1', [id]);
        }
        for (const id of targetIds) {
          await pool.query('DELETE FROM public.admin_audit WHERE target_id = $1', [id]);
        }
        for (const id of profileIds) {
          await pool.query('DELETE FROM public.profiles WHERE id = $1', [id]);
          await pool.query('DELETE FROM auth.users WHERE id = $1', [id]);
        }
      } finally {
        await pool.query('ALTER TABLE public.contract_acceptances ENABLE TRIGGER contract_acceptances_immutable');
        await pool.end();
      }
    }
  });

  const server = () => app.getHttpServer();

  it('whenOverrideApplied_thenStateMirrorAndBothAuditClasses', async () => {
    const tenant = await createTenant({ plan: 'standard', status: 'trial', memberRole: 'owner', sub: { plan: 'standard', status: 'trial' } });
    const response = await request(server())
      .post(`/admin/writes/tenants/${tenant.id}/subscription-override`)
      .set(adminAuth())
      .send({ plan: 'pro', status: 'active', reason: '  upgrade comercial  ' })
      .expect(200);
    expect(response.body).toEqual({
      version: 'v1',
      data: { outcome: 'applied', reason: null, plan_slug: 'pro', status: 'active', invoice_id: null },
    });
    const sub = await pool.query(`SELECT plan_slug, status FROM public.tenant_subscriptions WHERE tenant_id=$1`, [tenant.id]);
    expect(sub.rows[0]).toEqual({ plan_slug: 'pro', status: 'active' });
    const mirrored = await pool.query(`SELECT plan_id, subscription_status FROM public.tenants WHERE id=$1`, [tenant.id]);
    expect(mirrored.rows[0]).toEqual({ plan_id: 'pro', subscription_status: 'active' });
    const rows = await auditRows(tenant.id);
    const explicit = rows.filter((r) => r.actor_id === ADMIN);
    const trigger = rows.filter((r) => r.actor_id === null && r.action === 'tenant_status_changed');
    expect(explicit).toHaveLength(1);
    expect(explicit[0].reason).toBe('subscription_override:upgrade comercial');
    expect(explicit[0].from_value).toBe('plan:standard;status:trial');
    expect(trigger.length).toBeGreaterThanOrEqual(2);
    expect(trigger.every((r) => r.reason === 'upgrade comercial')).toBe(true);
  }, 30_000);

  it('whenOverrideTransitionInvalid_then200RejectedOneExplicitAuditZeroUpdate', async () => {
    const tenant = await createTenant({ plan: 'pro', status: 'active', memberRole: 'owner', sub: { plan: 'pro', status: 'active' } });
    const response = await request(server())
      .post(`/admin/writes/tenants/${tenant.id}/subscription-override`)
      .set(adminAuth())
      .send({ status: 'trial', reason: 'motivo valido' })
      .expect(200);
    expect(response.body.data).toEqual({
      outcome: 'rejected', reason: 'subscription-transition-invalid', plan_slug: null, status: null, invoice_id: null,
    });
    const sub = await pool.query(`SELECT status FROM public.tenant_subscriptions WHERE tenant_id=$1`, [tenant.id]);
    expect(sub.rows[0].status).toBe('active');
    const rows = await auditRows(tenant.id);
    expect(rows.filter((r) => r.actor_id === ADMIN)).toHaveLength(1);
    expect(rows.filter((r) => r.actor_id === ADMIN)[0].reason).toBe('subscription-transition-invalid');
    expect(rows.filter((r) => r.action === 'tenant_status_changed')).toHaveLength(0);
  }, 30_000);

  it('whenOverrideInvalidInputs_thenNamedErrorsWithoutIdEco', async () => {
    const tenant = await createTenant({ plan: 'pro', status: 'active', memberRole: 'owner', sub: { plan: 'pro', status: 'active' } });
    const short = await request(server())
      .post(`/admin/writes/tenants/${tenant.id}/subscription-override`)
      .set(adminAuth()).send({ reason: 'ab' }).expect(400);
    expect(short.body).toEqual({ version: 'v1', error: 'tenant-reason-invalid' });
    const badPlan = await request(server())
      .post(`/admin/writes/tenants/${tenant.id}/subscription-override`)
      .set(adminAuth()).send({ plan: 'inexistente', reason: 'motivo valido' }).expect(400);
    expect(badPlan.body).toEqual({ version: 'v1', error: 'tenant-plan-invalid' });
    const badStatus = await request(server())
      .post(`/admin/writes/tenants/${tenant.id}/subscription-override`)
      .set(adminAuth()).send({ status: 'bogus', reason: 'motivo valido' }).expect(400);
    expect(badStatus.body).toEqual({ version: 'v1', error: 'tenant-status-invalid' });
    const missingTenant = randomUUID();
    const notFound = await request(server())
      .post(`/admin/writes/tenants/${missingTenant}/subscription-override`)
      .set(adminAuth()).send({ reason: 'motivo valido' }).expect(404);
    expect(notFound.body).toEqual({ version: 'v1', error: 'tenant-not-found' });
    expect(JSON.stringify(notFound.body)).not.toContain(missingTenant);
    const noSub = await createTenant({ plan: 'free', status: 'active', memberRole: 'owner', sub: null });
    const noSubRes = await request(server())
      .post(`/admin/writes/tenants/${noSub.id}/subscription-override`)
      .set(adminAuth()).send({ reason: 'motivo valido' }).expect(404);
    expect(noSubRes.body).toEqual({ version: 'v1', error: 'subscription-not-found' });
  }, 30_000);

  it('whenOverrideDowngradeWithPeriod_thenDeferredPendingAndNoInvoice', async () => {
    const tenant = await createTenant({ plan: 'pro', status: 'active', memberRole: 'owner', sub: { plan: 'pro', status: 'active', period: true } });
    const response = await request(server())
      .post(`/admin/writes/tenants/${tenant.id}/subscription-override`)
      .set(adminAuth()).send({ plan: 'standard', reason: 'downgrade pedido' }).expect(200);
    expect(response.body.data.outcome).toBe('applied');
    expect(response.body.data.plan_slug).toBe('pro');
    const sub = await pool.query(
      `SELECT plan_slug, pending_plan_slug, pending_plan_at::text AS pending_plan_at FROM public.tenant_subscriptions WHERE tenant_id=$1`,
      [tenant.id],
    );
    expect(sub.rows[0].plan_slug).toBe('pro');
    expect(sub.rows[0].pending_plan_slug).toBe('standard');
    expect(sub.rows[0].pending_plan_at).toBe('2026-01-31');
    const invoices = await pool.query('SELECT count(*)::int AS n FROM public.tenant_invoices WHERE tenant_id=$1', [tenant.id]);
    expect(invoices.rows[0].n).toBe(0);
  }, 30_000);

  it('whenOverrideConcurrent_thenExactlyOneApplied', async () => {
    const tenant = await createTenant({ plan: 'standard', status: 'trial', memberRole: 'owner', sub: { plan: 'standard', status: 'trial' } });
    const post = (status: string) =>
      request(server())
        .post(`/admin/writes/tenants/${tenant.id}/subscription-override`)
        .set(adminAuth()).send({ status, reason: 'concorrencia teste' });
    const [a, b] = await Promise.all([post('active'), post('canceled')]);
    const outcomes = [a.body.data?.outcome, b.body.data?.outcome].sort();
    expect(outcomes).toEqual(['applied', 'rejected']);
    const sub = await pool.query('SELECT status FROM public.tenant_subscriptions WHERE tenant_id=$1', [tenant.id]);
    expect(['active', 'canceled']).toContain(sub.rows[0].status);
    const invoices = await pool.query('SELECT count(*)::int AS n FROM public.tenant_invoices WHERE tenant_id=$1', [tenant.id]);
    expect(invoices.rows[0].n).toBe(0);
  }, 30_000);

  it('whenRegisterQuotaOverride_thenAuditPlusTokenLinkedAndRepeatEmitsSecondPair', async () => {
    const tenant = await createTenant({ plan: 'free', status: 'active', memberRole: 'owner', sub: null });
    const body = { resourceType: 'transactions', reason: 'motivo longo valido' };
    const first = await request(server())
      .post(`/admin/writes/tenants/${tenant.id}/quota-overrides`)
      .set(adminAuth()).send(body).expect(200);
    expect(first.body).toEqual({ version: 'v1', data: { registered: true } });
    let tokens = await pool.query(
      `SELECT o.audit_id, a.actor_id, a.action FROM private.plan_quota_overrides o
       JOIN public.admin_audit a ON a.id = o.audit_id WHERE o.tenant_id=$1`,
      [tenant.id],
    );
    expect(tokens.rows).toHaveLength(1);
    expect(tokens.rows[0].actor_id).toBe(ADMIN);
    expect(tokens.rows[0].action).toBe('quota_override');
    // não-idempotência declarada (paridade 0033): repetição emite novo par
    await request(server())
      .post(`/admin/writes/tenants/${tenant.id}/quota-overrides`)
      .set(adminAuth()).send(body).expect(200);
    tokens = await pool.query('SELECT count(*)::int AS n FROM private.plan_quota_overrides WHERE tenant_id=$1', [tenant.id]);
    expect(tokens.rows[0].n).toBe(2);
  }, 30_000);

  it('whenRegisterInvalid_thenNamedErrorsZeroRows', async () => {
    const tenant = await createTenant({ plan: 'free', status: 'active', memberRole: 'owner', sub: null });
    const badResource = await request(server())
      .post(`/admin/writes/tenants/${tenant.id}/quota-overrides`)
      .set(adminAuth()).send({ resourceType: 'inexistente', reason: 'motivo longo valido' }).expect(400);
    expect(badResource.body).toEqual({ version: 'v1', error: 'override-resource-invalid' });
    const short = await request(server())
      .post(`/admin/writes/tenants/${tenant.id}/quota-overrides`)
      .set(adminAuth()).send({ resourceType: 'accounts', reason: 'curto' }).expect(400);
    expect(short.body).toEqual({ version: 'v1', error: 'override-reason-too-short' });
    const missing = await request(server())
      .post(`/admin/writes/tenants/${randomUUID()}/quota-overrides`)
      .set(adminAuth()).send({ resourceType: 'accounts', reason: 'motivo longo valido' }).expect(404);
    expect(missing.body).toEqual({ version: 'v1', error: 'tenant-not-found' });
    const counts = await pool.query(
      `SELECT (SELECT count(*) FROM private.plan_quota_overrides WHERE tenant_id=$1)::int AS tokens,
              (SELECT count(*) FROM public.admin_audit WHERE tenant_id=$1 AND action='quota_override')::int AS audits`,
      [tenant.id],
    );
    expect(counts.rows[0]).toEqual({ tokens: 0, audits: 0 });
  }, 30_000);

  it('whenRegisterTokenInsertFails_thenRollbackTotalZeroAudit', async () => {
    const tenant = await createTenant({ plan: 'free', status: 'active', memberRole: 'owner', sub: null });
    await pool.query('REVOKE INSERT ON private.plan_quota_overrides FROM control_plane_app_role');
    try {
      const response = await request(server())
        .post(`/admin/writes/tenants/${tenant.id}/quota-overrides`)
        .set(adminAuth()).send({ resourceType: 'budgets', reason: 'motivo longo valido' }).expect(500);
      expect(response.body).toEqual({ version: 'v1', error: 'admin-write-failed' });
    } finally {
      await pool.query('GRANT INSERT ON private.plan_quota_overrides TO control_plane_app_role');
    }
    const counts = await pool.query(
      `SELECT (SELECT count(*) FROM private.plan_quota_overrides WHERE tenant_id=$1)::int AS tokens,
              (SELECT count(*) FROM public.admin_audit WHERE tenant_id=$1 AND action='quota_override')::int AS audits`,
      [tenant.id],
    );
    expect(counts.rows[0]).toEqual({ tokens: 0, audits: 0 });
  }, 30_000);

  async function seedInvite(target: string) {
    targetIds.add(target);
    await pool.query(
      `INSERT INTO public.admin_audit (actor_id, target_id, tenant_id, action, reason)
       VALUES ($1,$2,NULL,'other','tenant_onboard_invite_requested')`,
      [randomUUID(), target],
    );
  }

  it('whenCancelPendingInvite_thenTrueOnceAndRepeatFalse', async () => {
    const target = await createProfile();
    await seedInvite(target);
    const first = await request(server())
      .post('/admin/writes/invite-cancellations')
      .set(adminAuth()).send({ targetUserId: target }).expect(200);
    expect(first.body).toEqual({ version: 'v1', data: true });
    const rows = (await auditRows(target)).filter((r) => r.reason === 'tenant_onboard_invite_cancelled');
    expect(rows).toHaveLength(1);
    expect(rows[0].actor_id).toBe(ADMIN);
    expect(rows[0].tenant_id).toBeNull();
    const second = await request(server())
      .post('/admin/writes/invite-cancellations')
      .set(adminAuth()).send({ targetUserId: target }).expect(200);
    expect(second.body).toEqual({ version: 'v1', data: false });
    const after = (await auditRows(target)).filter((r) => r.reason === 'tenant_onboard_invite_cancelled');
    expect(after).toHaveLength(1);
  }, 30_000);

  it('whenCancelLinkedTarget_then409ZeroWritesAndLinkIntact', async () => {
    const tenant = await createTenant({ plan: 'free', status: 'active', memberRole: 'member', sub: null });
    const target = tenant.owner;
    targetIds.add(target);
    await seedInvite(target);
    const before = (await auditRows(target)).length;
    const response = await request(server())
      .post('/admin/writes/invite-cancellations')
      .set(adminAuth()).send({ targetUserId: target }).expect(409);
    expect(response.body).toEqual({ version: 'v1', error: 'invite-not-pending' });
    expect((await auditRows(target)).length).toBe(before);
    const member = await pool.query('SELECT role FROM public.tenant_members WHERE tenant_id=$1 AND user_id=$2', [tenant.id, target]);
    expect(member.rows).toHaveLength(1);
  }, 30_000);

  it('whenCancelConcurrent_thenOneTrueOneFalseOneAuditRow', async () => {
    const target = await createProfile();
    await seedInvite(target);
    const post = () =>
      request(server()).post('/admin/writes/invite-cancellations').set(adminAuth()).send({ targetUserId: target });
    const [a, b] = await Promise.all([post(), post()]);
    expect([a.body.data, b.body.data].sort()).toEqual([false, true]);
    const rows = (await auditRows(target)).filter((r) => r.reason === 'tenant_onboard_invite_cancelled');
    expect(rows).toHaveLength(1);
  }, 30_000);

  it('whenRepairMissingSubscription_thenInsertsPieceAuditAndMirrors', async () => {
    const tenant = await createTenant({ plan: 'free', status: 'trial', memberRole: 'owner', sub: null });
    const response = await request(server())
      .post(`/admin/writes/tenants/${tenant.id}/onboarding-repair`)
      .set(adminAuth()).send({}).expect(200);
    expect(response.body).toEqual({ version: 'v1', data: 'onboarding-complete' });
    const sub = await pool.query('SELECT plan_slug, status, billing_day FROM public.tenant_subscriptions WHERE tenant_id=$1', [tenant.id]);
    expect(sub.rows[0]).toEqual({ plan_slug: 'free', status: 'active', billing_day: null });
    const mirrored = await pool.query('SELECT subscription_status FROM public.tenants WHERE id=$1', [tenant.id]);
    expect(mirrored.rows[0].subscription_status).toBe('active');
    const rows = await auditRows(tenant.id);
    const explicit = rows.filter((r) => r.reason === 'tenant_onboard_repaired:subscription');
    expect(explicit).toHaveLength(1);
    expect(explicit[0].actor_id).toBe(ADMIN);
    const trigger = rows.filter((r) => r.actor_id === null && r.action === 'tenant_status_changed');
    expect(trigger.length).toBeGreaterThanOrEqual(1);
    expect(trigger.every((r) => r.reason === 'onboarding')).toBe(true);
  }, 30_000);

  it('whenRepairCompleteOrPrevalidationFails_thenNoWrites', async () => {
    const complete = await createTenant({ plan: 'free', status: 'active', memberRole: 'owner', sub: { plan: 'free', status: 'active' } });
    const beforeComplete = (await auditRows(complete.id)).length;
    const done = await request(server())
      .post(`/admin/writes/tenants/${complete.id}/onboarding-repair`)
      .set(adminAuth()).send({}).expect(200);
    expect(done.body).toEqual({ version: 'v1', data: 'onboarding-complete' });
    expect((await auditRows(complete.id)).length).toBe(beforeComplete);

    const noAcceptance = await createTenant({ plan: 'free', status: 'active', memberRole: 'owner', acceptance: false, sub: { plan: 'free', status: 'active' } });
    const manual = await request(server())
      .post(`/admin/writes/tenants/${noAcceptance.id}/onboarding-repair`)
      .set(adminAuth()).send({}).expect(400);
    expect(manual.body).toEqual({ version: 'v1', error: 'tenant-onboarding-acceptance-manual' });
    expect((await auditRows(noAcceptance.id)).filter((r) => r.actor_id === ADMIN)).toHaveLength(0);

    const drift = await createTenant({ plan: 'free', status: 'active', memberRole: 'member', sub: { plan: 'free', status: 'active' } });
    const roleDrift = await request(server())
      .post(`/admin/writes/tenants/${drift.id}/onboarding-repair`)
      .set(adminAuth()).send({}).expect(409);
    expect(roleDrift.body).toEqual({ version: 'v1', error: 'tenant-onboarding-membership-role-manual' });
    expect((await auditRows(drift.id)).filter((r) => r.actor_id === ADMIN)).toHaveLength(0);

    const canceled = await createTenant({ plan: 'free', status: 'canceled', memberRole: 'owner', sub: null });
    const canceledRes = await request(server())
      .post(`/admin/writes/tenants/${canceled.id}/onboarding-repair`)
      .set(adminAuth()).send({}).expect(409);
    expect(canceledRes.body).toEqual({ version: 'v1', error: 'subscription-canceled-readonly' });
    const subCount = await pool.query('SELECT count(*)::int AS n FROM public.tenant_subscriptions WHERE tenant_id=$1', [canceled.id]);
    expect(subCount.rows[0].n).toBe(0);
  }, 30_000);

  it('whenRepairConcurrent_thenSingleEffectNoRawConstraintError', async () => {
    const tenant = await createTenant({ plan: 'free', status: 'trial', memberRole: 'owner', sub: null });
    const post = () =>
      request(server()).post(`/admin/writes/tenants/${tenant.id}/onboarding-repair`).set(adminAuth()).send({});
    const [a, b] = await Promise.all([post(), post()]);
    expect(a.body).toEqual({ version: 'v1', data: 'onboarding-complete' });
    expect(b.body).toEqual({ version: 'v1', data: 'onboarding-complete' });
    const subs = await pool.query('SELECT count(*)::int AS n FROM public.tenant_subscriptions WHERE tenant_id=$1', [tenant.id]);
    expect(subs.rows[0].n).toBe(1);
    const rows = (await auditRows(tenant.id)).filter((r) => r.reason === 'tenant_onboard_repaired:subscription');
    expect(rows).toHaveLength(1);
  }, 30_000);

  it('whenNonAdminAgainstRealDb_then403AndZeroWrites', async () => {
    const target = await createProfile();
    await seedInvite(target);
    const response = await request(server())
      .post('/admin/writes/invite-cancellations')
      .set(otherAuth()).send({ targetUserId: target }).expect(403);
    expect(response.body).toEqual({ version: 'v1', error: 'operator-not-admin' });
    const rows = (await auditRows(target)).filter((r) => r.reason === 'tenant_onboard_invite_cancelled');
    expect(rows).toHaveLength(0);
  }, 30_000);
});
