import { describe, expect, it } from 'vitest';
import { PgAdminReadRepository } from '../src/admin-reads/adapters/pg/admin-reads.repository';
import type { NamedDatabase } from '../src/database/database.tokens';

const ACTOR = '11111111-1111-4111-8111-111111111111';
const TENANT = '22222222-2222-4222-8222-222222222222';
const USER = '33333333-3333-4333-8333-333333333333';
const EXT_KEY_PREFIX = 'ps' + 'p_';

interface RecordedQuery {
  sql: string;
  params: unknown[];
}

type Handler = (sql: string, params: unknown[]) => { rows: Array<Record<string, unknown>> };

class FakePool {
  queries: RecordedQuery[] = [];

  constructor(private readonly handler: Handler) {}

  async connect() {
    const queries = this.queries;
    const handler = this.handler;
    return {
      async query(sql: string, params: unknown[] = []) {
        queries.push({ sql, params });
        if (/^\s*(BEGIN|COMMIT|ROLLBACK)/i.test(sql) || sql.includes('SET LOCAL ROLE') || sql.includes('set_config')) {
          return { rows: [] };
        }
        return handler(sql, params);
      },
      release: () => undefined,
    };
  }
}

function repoWith(handler: Handler) {
  const pool = new FakePool(handler);
  const named = { pool } as unknown as NamedDatabase;
  return { pool, repo: new PgAdminReadRepository(named) };
}

const TS = new Date('2026-01-02T03:04:05.000Z');

describe('PgAdminReadRepository (reserva TS, S1 refutou P-R1)', () => {
  it('whenListTenants_thenEscapesLikeWhitelistsSortAndTrimsCharPadding', async () => {
    const { pool, repo } = repoWith(() => ({
      rows: [
        {
          id: TENANT, kind: 'pj', cpf: '12345678901', cnpj: '11222333000181   ',
          razao_social: 'Empresa', nome_fantasia: null, plan_id: 'pro',
          subscription_status: 'active', created_at: TS, owner_user_id: USER,
        },
      ],
    }));
    const rows = await repo.listTenants(ACTOR, {
      search: 'a%b_c\\d', status: 'active', sort: 'name', dir: 'asc', limit: 100, offset: 0,
    });
    expect(rows[0]?.cnpj).toBe('11222333000181');
    expect(rows[0]?.created_at).toBe(TS.toISOString());
    const select = pool.queries.find((q) => q.sql.includes('FROM public.tenants'));
    expect(select?.sql).toContain('ORDER BY "razao_social" ASC, t.id ASC');
    expect(select?.params).toEqual(['%a\\%b\\_c\\\\d%', 'active', 100, 0]);
    expect(select?.sql).toContain('auth.users');
  });

  it('whenCountTenants_thenBigintStringConvertedAndOverflowNamed', async () => {
    const ok = repoWith(() => ({ rows: [{ total: '9007199254740991' }] }));
    await expect(ok.repo.countTenants(ACTOR, { search: undefined, status: undefined })).resolves.toBe(9007199254740991);

    const overflow = repoWith(() => ({ rows: [{ total: '9007199254740993' }] }));
    await expect(overflow.repo.countTenants(ACTOR, { search: undefined, status: undefined })).rejects.toMatchObject({
      code: 'admin-read-overflow', status: 500,
    });
  });

  it('whenGetTenant_thenAuditInsertWithActorBeforeSelectAnd404WithoutInsert', async () => {
    const found = repoWith((sql) => {
      if (sql.includes('INSERT INTO public.admin_audit')) return { rows: [] };
      if (sql.includes('SELECT 1 FROM public.tenants')) return { rows: [{ found: true }] };
      return {
        rows: [
          {
            id: TENANT, kind: 'pf', document: '12345678901', razao_social: 'P', nome_fantasia: null,
            plan_id: 'pro', subscription_status: 'trial', created_at: TS,
          },
        ],
      };
    });
    const rows = await found.repo.getTenant(ACTOR, TENANT);
    expect(rows).toHaveLength(1);
    const insert = found.pool.queries.find((q) => q.sql.includes('INSERT INTO public.admin_audit'));
    expect(insert?.params).toEqual([ACTOR, TENANT, TENANT]);
    expect(insert?.sql).toContain("'other', 'internal_admin_read'");
    const mainSelectIdx = found.pool.queries.findIndex((q) => q.sql.includes('CASE WHEN t.kind'));
    const insertIdx = found.pool.queries.findIndex((q) => q.sql.includes('INSERT INTO public.admin_audit'));
    expect(insertIdx).toBeGreaterThanOrEqual(0);
    expect(insertIdx).toBeLessThan(mainSelectIdx);

    const missing = repoWith((sql) => {
      if (sql.includes('SELECT 1 FROM public.tenants')) return { rows: [] };
      return { rows: [] };
    });
    await expect(missing.repo.getTenant(ACTOR, TENANT)).rejects.toMatchObject({
      code: 'tenant-not-found', status: 404,
    });
    expect(missing.pool.queries.some((q) => q.sql.includes('INSERT INTO public.admin_audit'))).toBe(false);
  });

  it('whenBilling_thenNoExternalProviderColumnsCap50AndAuditInsert', async () => {
    const { pool, repo } = repoWith((sql) => {
      if (sql.includes('INSERT INTO public.admin_audit')) return { rows: [] };
      if (sql.includes('SELECT 1 FROM public.tenants')) return { rows: [{ found: true }] };
      if (sql.includes('FROM public.tenant_subscriptions')) {
        return {
          rows: [
            {
              plan_slug: 'pro', status: 'active', trial_ends_at: null, billing_day: 10,
              period_start: TS, period_end: TS, past_due_since: null, pending_plan_slug: null,
              pending_plan_at: null, cancel_at_period_end: false, created_at: TS, updated_at: TS,
            },
          ],
        };
      }
      if (sql.includes('count(*)')) return { rows: [{ total: 60 }] };
      return {
        rows: [
          {
            id: USER, competencia: new Date(2026, 11, 1), period_start: TS, period_end: TS,
            due_date: new Date(2026, 11, 10), amount_cents: 2599, status: 'paid',
            paid_at: TS, created_at: TS,
          },
        ],
      };
    });
    const billing = await repo.getTenantBilling(ACTOR, TENANT);
    expect(billing.usage).toBeNull();
    expect(billing.invoices).toMatchObject({ total: 60 });
    expect(billing.invoices.items[0]).toMatchObject({ amount_cents: 2599, competencia: '2026-12-01' });
    expect(billing.subscription?.period_start).toBe(TS.toISOString());
    const allSql = pool.queries.map((q) => q.sql).join('\n');
    expect(allSql).not.toContain(EXT_KEY_PREFIX);
    expect(allSql).toContain('LIMIT 50');
    expect(pool.queries.some((q) => q.sql.includes('INSERT INTO public.admin_audit'))).toBe(true);
  });

  it('whenUsagePlanLimitsMissing_then500Named', async () => {
    const { repo } = repoWith((sql) => {
      if (sql.includes('plan_id FROM public.tenants')) return { rows: [{ plan_id: 'pro' }] };
      return { rows: [] };
    });
    await expect(repo.getTenantUsage(ACTOR, TENANT)).rejects.toMatchObject({
      code: 'plan-limits-missing', status: 500,
    });
  });

  it('whenUsageOk_thenFiveFixedRowsAndAuditInsertWithActor', async () => {
    const { pool, repo } = repoWith((sql) => {
      if (sql.includes('INSERT INTO public.admin_audit')) return { rows: [] };
      if (sql.includes('FROM public.plan_limits')) {
        return { rows: [{ max_transactions_month: 100, max_accounts: null, max_credit_cards: 5, max_budgets: 3, max_members: 10 }] };
      }
      if (sql.includes('SELECT t.plan_id')) return { rows: [{ plan_id: 'pro' }] };
      if (sql.includes('count(*)')) return { rows: [{ used: '42' }] };
      return { rows: [] };
    });
    const rows = await repo.getTenantUsage(ACTOR, TENANT);
    expect(rows).toEqual([
      { resource: 'transactions', used: 42, limit_max: 100 },
      { resource: 'accounts', used: 42, limit_max: null },
      { resource: 'credit_cards', used: 42, limit_max: 5 },
      { resource: 'budgets', used: 42, limit_max: 3 },
      { resource: 'members', used: 42, limit_max: 10 },
    ]);
    const insert = pool.queries.find((q) => q.sql.includes('INSERT INTO public.admin_audit'));
    expect(insert?.params[0]).toBe(ACTOR);
    expect(pool.queries.map((q) => q.sql).join('\n')).toContain("AT TIME ZONE 'America/Sao_Paulo'");
  });

  it('whenOnboardingState_thenMissingInFixedOrderAnd404', async () => {
    const missing = repoWith(() => ({
      rows: [{ owner_user_id: USER, has_membership: false, has_acceptance: true, has_subscription: false }],
    }));
    await expect(missing.repo.tenantOnboardingState(ACTOR, TENANT)).resolves.toEqual([
      { tenant_id: TENANT, state: 'tenant-provision-failed', missing: ['membership', 'subscription'] },
    ]);
    const absent = repoWith(() => ({ rows: [] }));
    await expect(absent.repo.tenantOnboardingState(ACTOR, TENANT)).rejects.toMatchObject({
      code: 'tenant-not-found', status: 404,
    });
  });

  it('whenPendingInvites_thenSqlHasNoEmailColumnAndClampOrder', async () => {
    const { pool, repo } = repoWith(() => ({
      rows: [{ invited_user_id: USER, requested_at: TS, age_hours: 3, state: 'invite-pending' }],
    }));
    const rows = await repo.listPendingInvites(ACTOR, { limit: 20, offset: 0 });
    expect(rows[0]?.requested_at).toBe(TS.toISOString());
    const sql = pool.queries.find((q) => q.sql.includes('last_request'))?.sql ?? '';
    expect(sql).not.toMatch(/\bemail\b|\bname\b/i);
    expect(sql).toContain('ORDER BY r.requested_at DESC, r.invited_user_id ASC');
  });

  it('whenInviteQuota_thenConsumptionWindowWithActorParam', async () => {
    const { pool, repo } = repoWith(() => ({ rows: [{ consumption: 3 }] }));
    await expect(repo.inviteQuota(ACTOR)).resolves.toBe(17);
    const query = pool.queries.find((q) => q.sql.includes('tenant_onboard_invite_requested'));
    expect(query?.params).toEqual([ACTOR]);
    expect(query?.sql).toContain("interval '1 hour'");

    const saturated = repoWith(() => ({ rows: [{ consumption: 25 }] }));
    await expect(saturated.repo.inviteQuota(ACTOR)).resolves.toBe(0);
  });

  it('whenSeriesEventCountOverflow_thenAdminReadOverflow', async () => {
    const { repo } = repoWith(() => ({
      rows: [{ competencia: new Date(2026, 11, 1), tenant_id: TENANT, events: '9007199254740993' }],
    }));
    await expect(
      repo.usageSeries(ACTOR, { from: '2026-01-01', to: '2026-12-01', tenant: undefined }),
    ).rejects.toMatchObject({ code: 'admin-read-overflow', status: 500 });
  });
});
