import { Inject, Injectable } from '@nestjs/common';
import type { Pool, PoolClient } from 'pg';
import { withControlPlaneAppRole } from '../../../database/control-plane-app-role';
import { CONTROL_PLANE_DB, type NamedDatabase } from '../../../database/database.tokens';
import { AdminReadError } from '../../domain/errors';
import { escapeLikePattern } from '../../domain/policy';
import type { AdminReadRepository } from '../../domain/ports';
import type {
  AdminAuditRow,
  AdminMemberRow,
  AdminMrrSummary,
  AdminPendingInviteRow,
  AdminTenantBilling,
  AdminTenantListRow,
  AdminTenantOnboardingRow,
  AdminTenantRow,
  AdminTenantSwitchRow,
  AdminTenantUsageRow,
  AdminUsageSeriesRow,
  NormalizedCountTenantsInput,
  NormalizedListAuditPageInput,
  NormalizedListPendingInvitesInput,
  NormalizedListTenantsInput,
  NormalizedListTenantSwitchesInput,
  NormalizedMrrSummaryInput,
  NormalizedUsageSeriesInput,
} from '../../domain/types';

/**
 * Reserva TS do ADR (§4 linha 7): spike S1 refutou P-R1 no staging local
 * (o banco do control-plane não enxerga `public`/`auth`), então as 13
 * consultas são SQL parametrizado aqui, com a mesma matriz de paridade.
 * Único ponto de SQL do módulo; toda chamada roda sob
 * `SET LOCAL ROLE control_plane_app_role` em transação (trilha fail-closed).
 */

type Row = Record<string, unknown>;

const SORT_COLUMNS: Record<string, string> = {
  created_at: 'created_at',
  name: 'razao_social',
  plan: 'plan_id',
  status: 'subscription_status',
};

function overflow(): AdminReadError {
  return new AdminReadError('admin-read-overflow', 500);
}

/** `bigint` do driver chega como string: converte só na faixa segura. */
function toSafeNumber(value: unknown): number {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) throw overflow();
    return value;
  }
  if (typeof value === 'string') {
    let parsed: bigint;
    try {
      parsed = BigInt(value);
    } catch {
      throw overflow();
    }
    if (parsed > BigInt(Number.MAX_SAFE_INTEGER) || parsed < BigInt(Number.MIN_SAFE_INTEGER)) {
      throw overflow();
    }
    return Number(parsed);
  }
  throw overflow();
}

function toIsoString(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function toDateString(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    const year = value.getFullYear();
    const month = String(value.getMonth() + 1).padStart(2, '0');
    const day = String(value.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
  return String(value);
}

function trimChar(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return String(value).trimEnd();
}

function asString(value: unknown): string {
  return String(value);
}

@Injectable()
export class PgAdminReadRepository implements AdminReadRepository {
  private readonly pool: Pool;

  constructor(@Inject(CONTROL_PLANE_DB) db: NamedDatabase) {
    this.pool = db.pool;
  }

  private async withActor<T>(actor: string, work: (client: PoolClient) => Promise<T>): Promise<T> {
    return withControlPlaneAppRole(this.pool, actor, work);
  }

  private async auditRead(client: PoolClient, actor: string, tenantId: string): Promise<void> {
    await client.query(
      `INSERT INTO public.admin_audit (actor_id, target_id, tenant_id, action, reason)
       VALUES ($1::uuid, $2::uuid, $3::uuid, 'other', 'internal_admin_read')`,
      [actor, tenantId, tenantId],
    );
  }

  async listTenants(_actor: string, input: NormalizedListTenantsInput): Promise<AdminTenantListRow[]> {
    return this.withActor(_actor, async (client) => {
      const column = SORT_COLUMNS[input.sort] ?? 'created_at';
      const direction = input.dir === 'asc' ? 'ASC' : 'DESC';
      const pattern = input.search !== undefined ? escapeLikePattern(input.search) : null;
      const { rows } = await client.query(
        `SELECT t.id, t.kind, t.cpf, t.cnpj, t.razao_social, t.nome_fantasia,
                t.plan_id, t.subscription_status, t.created_at, t.owner_user_id
         FROM public.tenants AS t
         WHERE ($1::text IS NULL OR t.razao_social ILIKE $1::text ESCAPE '\'
            OR t.nome_fantasia ILIKE $1::text ESCAPE '\' OR t.cpf ILIKE $1::text ESCAPE '\'
            OR t.cnpj ILIKE $1::text ESCAPE '\'
            OR EXISTS (SELECT 1 FROM auth.users AS u
                       WHERE u.id = t.owner_user_id AND u.email ILIKE $1::text ESCAPE '\'))
           AND ($2::text IS NULL OR t.subscription_status = $2::text)
         ORDER BY "${column}" ${direction}, t.id ASC
         LIMIT $3::int OFFSET $4::int`,
        [pattern, input.status ?? null, input.limit, input.offset],
      );
      return (rows as Row[]).map((row) => ({
        id: asString(row.id),
        kind: asString(row.kind),
        cpf: trimChar(row.cpf),
        cnpj: trimChar(row.cnpj),
        razao_social: asString(row.razao_social),
        nome_fantasia: row.nome_fantasia === null || row.nome_fantasia === undefined ? null : asString(row.nome_fantasia),
        plan_id: asString(row.plan_id),
        subscription_status: asString(row.subscription_status),
        created_at: toIsoString(row.created_at) as string,
        owner_user_id: asString(row.owner_user_id),
      }));
    });
  }

  async countTenants(_actor: string, input: NormalizedCountTenantsInput): Promise<number> {
    return this.withActor(_actor, async (client) => {
      const pattern = input.search !== undefined ? escapeLikePattern(input.search) : null;
      const { rows } = await client.query(
        `SELECT count(*)::bigint AS total
         FROM public.tenants AS t
         WHERE ($1::text IS NULL OR t.razao_social ILIKE $1::text ESCAPE '\'
            OR t.nome_fantasia ILIKE $1::text ESCAPE '\' OR t.cpf ILIKE $1::text ESCAPE '\'
            OR t.cnpj ILIKE $1::text ESCAPE '\'
            OR EXISTS (SELECT 1 FROM auth.users AS u
                       WHERE u.id = t.owner_user_id AND u.email ILIKE $1::text ESCAPE '\'))
           AND ($2::text IS NULL OR t.subscription_status = $2::text)`,
        [pattern, input.status ?? null],
      );
      return toSafeNumber((rows as Row[])[0]?.total);
    });
  }

  async getTenant(actor: string, tenantId: string): Promise<AdminTenantRow[]> {
    return this.withActor(actor, async (client) => {
      const found = await client.query(
        'SELECT 1 FROM public.tenants AS t WHERE t.id = $1::uuid',
        [tenantId],
      );
      if ((found.rows as Row[]).length === 0) throw new AdminReadError('tenant-not-found', 404);
      await this.auditRead(client, actor, tenantId);
      const { rows } = await client.query(
        `SELECT t.id, t.kind,
                (CASE WHEN t.kind = 'pj' THEN t.cnpj WHEN t.kind = 'pf' THEN t.cpf ELSE NULL END)::text AS document,
                t.razao_social, t.nome_fantasia, t.plan_id, t.subscription_status, t.created_at
         FROM public.tenants AS t
         WHERE t.id = $1::uuid`,
        [tenantId],
      );
      return (rows as Row[]).map((row) => ({
        id: asString(row.id),
        kind: asString(row.kind),
        document: trimChar(row.document),
        razao_social: asString(row.razao_social),
        nome_fantasia: row.nome_fantasia === null || row.nome_fantasia === undefined ? null : asString(row.nome_fantasia),
        plan_id: asString(row.plan_id),
        subscription_status: asString(row.subscription_status),
        created_at: toIsoString(row.created_at) as string,
      }));
    });
  }

  async listMembers(_actor: string, tenantId: string): Promise<AdminMemberRow[]> {
    return this.withActor(_actor, async (client) => {
      const { rows } = await client.query(
        `SELECT tm.user_id, tm.role, tm.created_at
         FROM public.tenant_members AS tm
         WHERE tm.tenant_id = $1::uuid
         ORDER BY tm.created_at ASC`,
        [tenantId],
      );
      return (rows as Row[]).map((row) => ({
        user_id: asString(row.user_id),
        role: asString(row.role),
        created_at: toIsoString(row.created_at) as string,
      }));
    });
  }

  async listAuditPage(_actor: string, input: NormalizedListAuditPageInput): Promise<AdminAuditRow[]> {
    return this.withActor(_actor, async (client) => {
      const { rows } = await client.query(
        `SELECT a.id, a.actor_id, a.target_id, a.tenant_id,
                a.action, a.from_value, a.to_value, a.reason, a.at
         FROM public.admin_audit AS a
         WHERE ($1::uuid IS NULL OR a.tenant_id = $1::uuid::uuid OR a.target_id = $1::uuid)
           AND ($2::text IS NULL OR a.action = $2::text)
         ORDER BY a.at DESC, a.id ASC
         LIMIT $3::int OFFSET $4::int`,
        [input.tenant ?? null, input.action ?? null, input.limit, input.offset],
      );
      return (rows as Row[]).map((row) => ({
        id: asString(row.id),
        actor_id: row.actor_id === null || row.actor_id === undefined ? null : asString(row.actor_id),
        target_id: row.target_id === null || row.target_id === undefined ? null : asString(row.target_id),
        tenant_id: row.tenant_id === null || row.tenant_id === undefined ? null : asString(row.tenant_id),
        action: asString(row.action),
        from_value: row.from_value === null || row.from_value === undefined ? null : asString(row.from_value),
        to_value: row.to_value === null || row.to_value === undefined ? null : asString(row.to_value),
        reason: row.reason === null || row.reason === undefined ? null : asString(row.reason),
        at: toIsoString(row.at) as string,
      }));
    });
  }

  async getTenantBilling(actor: string, tenantId: string): Promise<AdminTenantBilling> {
    return this.withActor(actor, async (client) => {
      const found = await client.query(
        'SELECT 1 FROM public.tenants AS t WHERE t.id = $1::uuid',
        [tenantId],
      );
      if ((found.rows as Row[]).length === 0) throw new AdminReadError('tenant-not-found', 404);
      await this.auditRead(client, actor, tenantId);

      const sub = await client.query(
        `SELECT s.plan_slug, s.status, s.trial_ends_at, s.billing_day,
                s.period_start, s.period_end, s.past_due_since, s.pending_plan_slug,
                s.pending_plan_at, s.cancel_at_period_end, s.created_at, s.updated_at
         FROM public.tenant_subscriptions AS s
         WHERE s.tenant_id = $1::uuid`,
        [tenantId],
      );
      const subRow = (sub.rows as Row[])[0];
      const subscription = subRow
        ? {
            plan_slug: asString(subRow.plan_slug),
            status: asString(subRow.status),
            trial_ends_at: toIsoString(subRow.trial_ends_at),
            billing_day:
              subRow.billing_day === null || subRow.billing_day === undefined
                ? null
                : toSafeNumber(subRow.billing_day),
            period_start: toIsoString(subRow.period_start),
            period_end: toIsoString(subRow.period_end),
            past_due_since: toIsoString(subRow.past_due_since),
            pending_plan_slug:
              subRow.pending_plan_slug === null || subRow.pending_plan_slug === undefined
                ? null
                : asString(subRow.pending_plan_slug),
            pending_plan_at: toIsoString(subRow.pending_plan_at),
            cancel_at_period_end:
              subRow.cancel_at_period_end === null || subRow.cancel_at_period_end === undefined
                ? null
                : Boolean(subRow.cancel_at_period_end),
            created_at: toIsoString(subRow.created_at) as string,
            updated_at: toIsoString(subRow.updated_at) as string,
          }
        : null;

      const totalResult = await client.query(
        'SELECT count(*) AS total FROM public.tenant_invoices AS i WHERE i.tenant_id = $1::uuid',
        [tenantId],
      );
      const total = toSafeNumber((totalResult.rows as Row[])[0]?.total);

      const itemsResult = await client.query(
        `SELECT i.id, i.competencia, i.period_start, i.period_end, i.due_date,
                i.amount_cents, i.status, i.paid_at, i.created_at
         FROM public.tenant_invoices AS i
         WHERE i.tenant_id = $1::uuid
         ORDER BY i.competencia DESC, i.id ASC
         LIMIT 50`,
        [tenantId],
      );
      const items = (itemsResult.rows as Row[]).map((row) => ({
        id: asString(row.id),
        competencia: toDateString(row.competencia) as string,
        period_start: toIsoString(row.period_start),
        period_end: toIsoString(row.period_end),
        due_date: toDateString(row.due_date),
        amount_cents: toSafeNumber(row.amount_cents),
        status: asString(row.status),
        paid_at: toIsoString(row.paid_at),
        created_at: toIsoString(row.created_at) as string,
      }));

      return { subscription, invoices: { items, total }, usage: null };
    });
  }

  async getTenantUsage(actor: string, tenantId: string): Promise<AdminTenantUsageRow[]> {
    return this.withActor(actor, async (client) => {
      const tenant = await client.query(
        'SELECT t.plan_id FROM public.tenants AS t WHERE t.id = $1::uuid',
        [tenantId],
      );
      const tenantRow = (tenant.rows as Row[])[0];
      if (!tenantRow) throw new AdminReadError('tenant-not-found', 404);
      await this.auditRead(client, actor, tenantId);

      const limits = await client.query(
        `SELECT pl.max_transactions_month, pl.max_accounts, pl.max_credit_cards,
                pl.max_budgets, pl.max_members
         FROM public.plan_limits AS pl
         WHERE pl.plan_slug = $1::text`,
        [asString(tenantRow.plan_id)],
      );
      const limitRow = (limits.rows as Row[])[0];
      if (!limitRow) throw new AdminReadError('plan-limits-missing', 500);
      const limitOf = (key: string): number | null =>
        limitRow[key] === null || limitRow[key] === undefined ? null : toSafeNumber(limitRow[key]);

      const counts: Array<{ resource: string; sql: string; limit: number | null }> = [
        {
          resource: 'transactions',
          sql: `SELECT count(*)::bigint AS used FROM public.transactions AS tx
                WHERE tx.tenant_id = $1::uuid
                  AND tx.created_at >= (pg_catalog.date_trunc('month', pg_catalog.now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo')`,
          limit: limitOf('max_transactions_month'),
        },
        {
          resource: 'accounts',
          sql: 'SELECT count(*)::bigint AS used FROM public.accounts AS acc WHERE acc.tenant_id = $1::uuid',
          limit: limitOf('max_accounts'),
        },
        {
          resource: 'credit_cards',
          sql: 'SELECT count(*)::bigint AS used FROM public.credit_cards AS cc WHERE cc.tenant_id = $1::uuid',
          limit: limitOf('max_credit_cards'),
        },
        {
          resource: 'budgets',
          sql: 'SELECT count(*)::bigint AS used FROM public.budgets AS bg WHERE bg.tenant_id = $1::uuid',
          limit: limitOf('max_budgets'),
        },
        {
          resource: 'members',
          sql: 'SELECT count(*)::bigint AS used FROM public.tenant_members AS tm WHERE tm.tenant_id = $1::uuid',
          limit: limitOf('max_members'),
        },
      ];

      const rows: AdminTenantUsageRow[] = [];
      for (const count of counts) {
        const result = await client.query(count.sql, [tenantId]);
        rows.push({
          resource: count.resource,
          used: toSafeNumber((result.rows as Row[])[0]?.used),
          limit_max: count.limit,
        });
      }
      return rows;
    });
  }

  async listTenantSwitches(_actor: string, input: NormalizedListTenantSwitchesInput): Promise<AdminTenantSwitchRow[]> {
    return this.withActor(_actor, async (client) => {
      const { rows } = await client.query(
        `SELECT s.actor_id, s.from_tenant_id, s.to_tenant_id, s.switched_at, s.source
         FROM public.tenant_switches AS s
         WHERE ($1::uuid IS NULL OR s.from_tenant_id = $1::uuid::uuid OR s.to_tenant_id = $1::uuid::uuid)
         ORDER BY s.switched_at DESC, s.id DESC
         LIMIT $2::int OFFSET $3::int`,
        [input.tenant ?? null, input.limit, input.offset],
      );
      return (rows as Row[]).map((row) => ({
        actor_id: row.actor_id === null || row.actor_id === undefined ? null : asString(row.actor_id),
        from_tenant_id:
          row.from_tenant_id === null || row.from_tenant_id === undefined ? null : asString(row.from_tenant_id),
        to_tenant_id:
          row.to_tenant_id === null || row.to_tenant_id === undefined ? null : asString(row.to_tenant_id),
        switched_at: toIsoString(row.switched_at) as string,
        source: asString(row.source),
      }));
    });
  }

  async usageSeries(_actor: string, input: NormalizedUsageSeriesInput): Promise<AdminUsageSeriesRow[]> {
    return this.withActor(_actor, async (client) => {
      const { rows } = await client.query(
        `SELECT ue.competencia, ue.tenant_id, count(*)::bigint AS events
         FROM public.usage_events AS ue
         WHERE ue.competencia BETWEEN $1::date AND $2::date
           AND ($3::uuid IS NULL OR ue.tenant_id = $3::uuid)
         GROUP BY ue.competencia, ue.tenant_id
         ORDER BY ue.competencia ASC, ue.tenant_id ASC`,
        [input.from, input.to, input.tenant ?? null],
      );
      return (rows as Row[]).map((row) => ({
        competencia: toDateString(row.competencia) as string,
        tenant_id: asString(row.tenant_id),
        events: toSafeNumber(row.events),
      }));
    });
  }

  async mrrSummary(_actor: string, input: NormalizedMrrSummaryInput): Promise<AdminMrrSummary> {
    return this.withActor(_actor, async (client) => {
      const mrr = await client.query(
        `SELECT COALESCE(sum(pc.price_cents), 0)::bigint AS mrr_cents, count(*)::int AS active_count
         FROM public.tenant_subscriptions AS s
         JOIN public.plan_catalog AS pc ON pc.slug = s.plan_slug
         WHERE s.status = 'active'`,
      );
      const pastDue = await client.query(
        `SELECT count(*)::int AS past_due_count
         FROM public.tenant_subscriptions AS s
         WHERE s.status = 'past_due'`,
      );
      const overdue = await client.query(
        `SELECT COALESCE(sum(i.amount_cents), 0)::bigint AS overdue_cents, count(*)::int AS overdue_count
         FROM public.tenant_invoices AS i
         WHERE i.status = 'overdue'`,
      );
      const mrrRow = (mrr.rows as Row[])[0] ?? {};
      const pastDueRow = (pastDue.rows as Row[])[0] ?? {};
      const overdueRow = (overdue.rows as Row[])[0] ?? {};
      return {
        competencia: input.competencia,
        mrr_cents: toSafeNumber(mrrRow.mrr_cents ?? 0),
        active_count: toSafeNumber(mrrRow.active_count ?? 0),
        past_due_count: toSafeNumber(pastDueRow.past_due_count ?? 0),
        overdue_cents: toSafeNumber(overdueRow.overdue_cents ?? 0),
        overdue_count: toSafeNumber(overdueRow.overdue_count ?? 0),
      };
    });
  }

  async listPendingInvites(_actor: string, input: NormalizedListPendingInvitesInput): Promise<AdminPendingInviteRow[]> {
    return this.withActor(_actor, async (client) => {
      const { rows } = await client.query(
        `WITH last_request AS (
           SELECT a.target_id AS invited_user_id, max(a.at) AS requested_at
           FROM public.admin_audit AS a
           WHERE a.action = 'other'
             AND a.reason = 'tenant_onboard_invite_requested'
           GROUP BY a.target_id
         )
         SELECT r.invited_user_id, r.requested_at,
                floor(EXTRACT(epoch FROM (now() - r.requested_at)) / 3600)::integer AS age_hours,
                'invite-pending'::text AS state
         FROM last_request AS r
         WHERE EXISTS (SELECT 1 FROM public.profiles AS p WHERE p.id = r.invited_user_id)
           AND NOT EXISTS (
             SELECT 1 FROM public.tenants AS t
             WHERE t.owner_user_id = r.invited_user_id
               AND t.subscription_status <> 'canceled'
           )
           AND NOT EXISTS (
             SELECT 1 FROM public.admin_audit AS c
             WHERE c.target_id = r.invited_user_id
               AND c.action = 'other'
               AND c.reason = 'tenant_onboard_invite_cancelled'
               AND c.at > r.requested_at
           )
         ORDER BY r.requested_at DESC, r.invited_user_id ASC
         LIMIT $1::int OFFSET $2::int`,
        [input.limit, input.offset],
      );
      return (rows as Row[]).map((row) => ({
        invited_user_id: asString(row.invited_user_id),
        requested_at: toIsoString(row.requested_at) as string,
        age_hours: toSafeNumber(row.age_hours),
        state: asString(row.state),
      }));
    });
  }

  async tenantOnboardingState(_actor: string, tenantId: string): Promise<AdminTenantOnboardingRow[]> {
    return this.withActor(_actor, async (client) => {
      const { rows } = await client.query(
        `SELECT t.owner_user_id,
                EXISTS (SELECT 1 FROM public.tenant_members AS tm
                        WHERE tm.tenant_id = t.id AND tm.user_id = t.owner_user_id AND tm.role = 'owner') AS has_membership,
                EXISTS (SELECT 1 FROM public.contract_acceptances AS ca
                        WHERE ca.tenant_id = t.id) AS has_acceptance,
                EXISTS (SELECT 1 FROM public.tenant_subscriptions AS s
                        WHERE s.tenant_id = t.id) AS has_subscription
         FROM public.tenants AS t
         WHERE t.id = $1::uuid`,
        [tenantId],
      );
      const row = (rows as Row[])[0];
      if (!row) throw new AdminReadError('tenant-not-found', 404);
      const missing: string[] = [];
      if (!row.has_membership) missing.push('membership');
      if (!row.has_acceptance) missing.push('acceptance');
      if (!row.has_subscription) missing.push('subscription');
      return [
        {
          tenant_id: tenantId,
          state: missing.length === 0 ? 'onboarding-complete' : 'tenant-provision-failed',
          missing,
        },
      ];
    });
  }

  async inviteQuota(actor: string): Promise<number> {
    return this.withActor(actor, async (client) => {
      const { rows } = await client.query(
        `SELECT count(*)::integer AS consumption
         FROM public.admin_audit AS a
         WHERE a.actor_id = $1::uuid
           AND a.action = 'other'
           AND a.reason = 'tenant_onboard_invite_requested'
           AND a.at > now() - interval '1 hour'`,
        [actor],
      );
      const consumption = toSafeNumber((rows as Row[])[0]?.consumption ?? 0);
      return Math.max(20 - consumption, 0);
    });
  }
}
