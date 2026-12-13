import { Inject, Injectable } from '@nestjs/common';
import type { Pool, PoolClient } from 'pg';
import { withControlPlaneAppRole } from '../../../database/control-plane-app-role';
import { CONTROL_PLANE_DB, type NamedDatabase } from '../../../database/database.tokens';
import { AdminWriteError } from '../../domain/errors';
import { subscriptionAuditReason } from '../../domain/policy';
import type { AdminWriteRepository } from '../../domain/ports';
import type {
  NormalizedQuotaOverrideInput,
  NormalizedSubscriptionOverrideInput,
  QuotaOverrideResult,
  SubscriptionOverrideResult,
} from '../../domain/types';

/**
 * Reserva B transacional do ADR (§4 linhas 2-3): cada escrita inteira em
 * 1 transação sob `SET LOCAL ROLE control_plane_app_role`, com o SQL
 * parametrizado replicando o corpo vigente (matriz, preços, ordem de peças,
 * pré-validações, reasons literais). Único ponto de SQL do módulo.
 * A trilha explícita é gravada aqui com `p_actor` = `Principal.sub`;
 * as linhas do trigger do espelho seguem produzidas pelo banco, com ator
 * nulo no caminho novo (DV-04 declarado). Erro em qualquer passo = rollback.
 */

type Row = Record<string, unknown>;

function asString(value: unknown): string {
  return String(value);
}

function asNullableString(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

function toSafeNumber(value: unknown): number {
  if (typeof value === 'number') return value;
  const parsed = BigInt(String(value));
  if (parsed > BigInt(Number.MAX_SAFE_INTEGER) || parsed < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new AdminWriteError('admin-write-failed', 500);
  }
  return Number(parsed);
}

@Injectable()
export class PgAdminWriteRepository implements AdminWriteRepository {
  private readonly pool: Pool;

  constructor(@Inject(CONTROL_PLANE_DB) db: NamedDatabase) {
    this.pool = db.pool;
  }

  private async withActor<T>(actor: string, work: (client: PoolClient) => Promise<T>): Promise<T> {
    return withControlPlaneAppRole(this.pool, actor, work);
  }

  private async auditInsert(
    client: PoolClient,
    row: {
      actor: string;
      target: string;
      tenant: string | null;
      action: string;
      from: string | null;
      to: string | null;
      reason: string;
    },
  ): Promise<string> {
    const { rows } = await client.query(
      `INSERT INTO public.admin_audit (actor_id, target_id, tenant_id, action, from_value, to_value, reason)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::text, $5::text, $6::text, $7::text)
       RETURNING id::text AS id`,
      [row.actor, row.target, row.tenant, row.action, row.from, row.to, row.reason],
    );
    return asString((rows as Row[])[0]?.id);
  }

  async overrideSubscription(
    actor: string,
    tenantId: string,
    input: NormalizedSubscriptionOverrideInput,
  ): Promise<SubscriptionOverrideResult> {
    return this.withActor(actor, async (client) => {
      const tenant = await client.query('SELECT 1 FROM public.tenants AS t WHERE t.id = $1::uuid', [tenantId]);
      if ((tenant.rows as Row[]).length === 0) {
        throw new AdminWriteError('tenant-not-found', 404);
      }

      const subResult = await client.query(
        `SELECT s.id::text AS id, s.plan_slug, s.status, s.billing_day,
                s.period_start, s.period_end, s.trial_ends_at, s.past_due_since,
                s.pending_plan_slug, s.pending_plan_at
         FROM public.tenant_subscriptions AS s
         WHERE s.tenant_id = $1::uuid
         FOR UPDATE`,
        [tenantId],
      );
      const sub = (subResult.rows as Row[])[0];
      if (!sub) throw new AdminWriteError('subscription-not-found', 404);

      const priceOf = async (slug: string): Promise<number> => {
        const { rows } = await client.query(
          'SELECT price_cents FROM public.plan_catalog WHERE slug = $1::text',
          [slug],
        );
        const row = (rows as Row[])[0];
        if (!row) throw new AdminWriteError('tenant-plan-invalid', 400);
        return toSafeNumber(row.price_cents);
      };

      if (input.plan !== undefined) await priceOf(input.plan);

      const currentPlan = asString(sub.plan_slug);
      const currentStatus = asString(sub.status);
      let targetPlan = input.plan ?? currentPlan;
      let targetStatus = input.status ?? currentStatus;

      // Plano free: sem aniversário, dunning nem fatura (paridade 0060).
      if (targetPlan === 'free' && currentStatus === 'past_due') {
        throw new AdminWriteError('tenant-status-invalid', 400);
      }
      if (targetPlan === 'free' && currentStatus === 'trial') {
        targetStatus = 'active';
      }
      if (targetStatus === 'past_due' && targetPlan === 'free') {
        throw new AdminWriteError('tenant-status-invalid', 400);
      }
      if (targetPlan === 'free' && targetStatus !== 'active' && targetStatus !== 'canceled') {
        throw new AdminWriteError('tenant-status-invalid', 400);
      }

      // Matriz de transição: inválida => rejected com 1 trilha explícita, 0 UPDATE.
      const transitionAllowed =
        (currentStatus === 'trial' && (targetStatus === 'active' || targetStatus === 'canceled')) ||
        (currentStatus === 'active' && targetStatus === 'past_due') ||
        (currentStatus === 'past_due' && targetStatus === 'active');
      if (targetStatus !== currentStatus && !transitionAllowed) {
        await this.auditInsert(client, {
          actor,
          target: tenantId,
          tenant: tenantId,
          action: 'other',
          from: currentStatus,
          to: null,
          reason: 'subscription-transition-invalid',
        });
        return {
          outcome: 'rejected',
          reason: 'subscription-transition-invalid',
          plan_slug: null,
          status: null,
          invoice_id: null,
        };
      }

      const oldPrice = await priceOf(currentPlan);
      const newPrice = await priceOf(targetPlan);
      const hasPeriod = sub.period_start != null && sub.period_end != null;

      let newPlan = currentPlan;
      let newBillingDay =
        sub.billing_day === null || sub.billing_day === undefined ? null : toSafeNumber(sub.billing_day);
      // Datas crus do driver passam direto como parâmetro `::date` (sem
      // ida-e-volta por string, que perderia o formato).
      let newStart: unknown = sub.period_start ?? null;
      let newEnd: unknown = sub.period_end ?? null;
      let newPendingPlan = asNullableString(sub.pending_plan_slug);
      let newPendingAt: unknown = sub.pending_plan_at ?? null;

      if (targetPlan !== currentPlan) {
        if (newPrice < oldPrice && hasPeriod) {
          // Downgrade diferido: entra no roll do ciclo corrente.
          newPendingPlan = targetPlan;
          newPendingAt = newEnd;
        } else {
          // Upgrade (ou troca sem ciclo aberto) é imediato.
          newPlan = targetPlan;
          newPendingPlan = null;
          newPendingAt = null;
          if (targetPlan === 'free') {
            newBillingDay = null;
            newStart = null;
            newEnd = null;
          } else if (newBillingDay === null) {
            const { rows } = await client.query(
              `SELECT EXTRACT(DAY FROM (now() AT TIME ZONE 'America/Sao_Paulo'))::int AS day`,
            );
            newBillingDay = toSafeNumber((rows as Row[])[0]?.day);
          }
        }
      }

      // Efeitos de status sobre trial/past_due decididos no UPDATE via CASE SQL
      // para preservar os valores crus do Postgres sem ida-e-volta de formato.
      const fromText = `plan:${currentPlan};status:${currentStatus}`;
      const toText = `plan:${newPlan};status:${targetStatus}`;

      await client.query("SELECT set_config('app.tenant_reason', $1::text, true)", [input.reason]);

      await client.query(
        `UPDATE public.tenant_subscriptions AS s
         SET plan_slug = $2::text,
             status = $3::text,
             billing_day = $4::smallint,
             period_start = $5::date,
             period_end = $6::date,
             trial_ends_at = CASE WHEN $3::text = 'active' THEN NULL ELSE s.trial_ends_at END,
             past_due_since = CASE
               WHEN $3::text = 'active' THEN NULL
               WHEN $3::text = 'past_due' THEN now()
               ELSE s.past_due_since END,
             pending_plan_slug = $7::text,
             pending_plan_at = $8::date
         WHERE s.id = $1::uuid`,
        [
          asString(sub.id),
          newPlan,
          targetStatus,
          newBillingDay,
          newStart,
          newEnd,
          newPendingPlan,
          newPendingAt,
        ],
      );

      await this.auditInsert(client, {
        actor,
        target: tenantId,
        tenant: tenantId,
        action: 'other',
        from: fromText,
        to: toText,
        reason: subscriptionAuditReason(input.reason),
      });

      return {
        outcome: 'applied',
        reason: null,
        plan_slug: newPlan,
        status: targetStatus,
        invoice_id: null,
      };
    });
  }

  async registerQuotaOverride(
    actor: string,
    tenantId: string,
    input: NormalizedQuotaOverrideInput,
  ): Promise<QuotaOverrideResult> {
    return this.withActor(actor, async (client) => {
      const tenant = await client.query('SELECT 1 FROM public.tenants AS t WHERE t.id = $1::uuid', [tenantId]);
      if ((tenant.rows as Row[]).length === 0) {
        throw new AdminWriteError('tenant-not-found', 404);
      }
      const auditId = await this.auditInsert(client, {
        actor,
        target: tenantId,
        tenant: tenantId,
        action: 'quota_override',
        from: input.resourceType,
        to: null,
        reason: input.reason,
      });
      await client.query(
        `INSERT INTO private.plan_quota_overrides (tenant_id, resource_type, audit_id)
         VALUES ($1::uuid, $2::text, $3::uuid)`,
        [tenantId, input.resourceType, auditId],
      );
      return { registered: true as const };
    });
  }

  async cancelInvite(actor: string, targetUserId: string): Promise<boolean> {
    return this.withActor(actor, async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))', [
        `admin-writes:cancel:${targetUserId}`,
      ]);

      const linked = await client.query(
        `SELECT EXISTS (SELECT 1 FROM public.tenants AS t WHERE t.owner_user_id = $1::uuid) AS is_owner,
                EXISTS (SELECT 1 FROM public.tenant_members AS tm WHERE tm.user_id = $1::uuid) AS is_member`,
        [targetUserId],
      );
      const linkRow = (linked.rows as Row[])[0];
      if (linkRow?.is_owner === true || linkRow?.is_member === true) {
        throw new AdminWriteError('invite-not-pending', 409);
      }

      const requested = await client.query(
        `SELECT max(a.at) AS requested_at
         FROM public.admin_audit AS a
         WHERE a.target_id = $1::uuid AND a.action = $2::text AND a.reason = $3::text`,
        [targetUserId, 'other', 'tenant_onboard_invite_requested'],
      );
      const requestedAt = (requested.rows as Row[])[0]?.requested_at;
      if (requestedAt === null || requestedAt === undefined) return false;

      const cancelled = await client.query(
        `SELECT 1 FROM public.admin_audit AS c
         WHERE c.target_id = $1::uuid AND c.action = $2::text AND c.reason = $3::text AND c.at > $4::timestamptz
         LIMIT 1`,
        [targetUserId, 'other', 'tenant_onboard_invite_cancelled', requestedAt],
      );
      if ((cancelled.rows as Row[]).length > 0) return false;

      await this.auditInsert(client, {
        actor,
        target: targetUserId,
        tenant: null,
        action: 'other',
        from: null,
        to: null,
        reason: 'tenant_onboard_invite_cancelled',
      });
      return true;
    });
  }

  async repairOnboarding(actor: string, tenantId: string): Promise<string> {
    return this.withActor(actor, async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))', [
        `admin-writes:repair:${tenantId}`,
      ]);

      const tenantResult = await client.query(
        `SELECT t.owner_user_id::text AS owner, t.plan_id, t.subscription_status
         FROM public.tenants AS t WHERE t.id = $1::uuid`,
        [tenantId],
      );
      const tenantRow = (tenantResult.rows as Row[])[0];
      if (!tenantRow) throw new AdminWriteError('tenant-not-found', 404);
      const owner = asString(tenantRow.owner);
      const plan = asString(tenantRow.plan_id);
      const subStatus = asString(tenantRow.subscription_status);

      const diag = await client.query(
        `SELECT EXISTS (SELECT 1 FROM public.tenant_members AS tm
                       WHERE tm.tenant_id = $1::uuid AND tm.user_id = $2::uuid AND tm.role = $3::text) AS has_membership,
                EXISTS (SELECT 1 FROM public.contract_acceptances AS ca
                        WHERE ca.tenant_id = $1::uuid) AS has_acceptance,
                EXISTS (SELECT 1 FROM public.tenant_subscriptions AS s
                        WHERE s.tenant_id = $1::uuid) AS has_subscription`,
        [tenantId, owner, 'owner'],
      );
      const d = (diag.rows as Row[])[0] ?? {};
      const missing: string[] = [];
      if (d.has_membership !== true) missing.push('membership');
      if (d.has_acceptance !== true) missing.push('acceptance');
      if (d.has_subscription !== true) missing.push('subscription');
      if (missing.length === 0) return 'onboarding-complete';

      // Pré-validações antes de qualquer INSERT, na ordem do corpo vigente.
      if (missing.includes('membership')) {
        const drift = await client.query(
          `SELECT EXISTS (SELECT 1 FROM public.tenant_members AS tm
                         WHERE tm.tenant_id = $1::uuid AND tm.user_id = $2::uuid) AS owner_member,
                  EXISTS (SELECT 1 FROM public.tenant_members AS tm
                          WHERE tm.tenant_id = $1::uuid AND tm.role = $3::text) AS any_owner`,
          [tenantId, owner, 'owner'],
        );
        const driftRow = (drift.rows as Row[])[0];
        if (driftRow?.owner_member === true || driftRow?.any_owner === true) {
          throw new AdminWriteError('tenant-onboarding-membership-role-manual', 409);
        }
      }
      if (missing.includes('subscription') && subStatus === 'canceled') {
        throw new AdminWriteError('subscription-canceled-readonly', 409);
      }
      if (missing.includes('subscription') && subStatus === 'past_due') {
        throw new AdminWriteError('tenant-onboarding-subscription-state-manual', 409);
      }
      if (missing.includes('acceptance')) {
        // `p_contract_version` fora do v1 inicial: aceite sem versão é manual.
        throw new AdminWriteError('tenant-onboarding-acceptance-manual', 400);
      }

      await client.query("SELECT set_config('app.tenant_write', 'on', true)");
      await client.query("SELECT set_config('app.tenant_reason', 'onboarding', true)");

      for (const piece of ['membership', 'acceptance', 'subscription'] as const) {
        if (!missing.includes(piece)) continue;
        if (piece === 'membership') {
          await client.query(
            `INSERT INTO public.tenant_members (tenant_id, user_id, role)
             VALUES ($1::uuid, $2::uuid, $3::text)`,
            [tenantId, owner, 'owner'],
          );
        } else if (piece === 'acceptance') {
          // Inalcançável no v1 (pré-validação acima); mantido estruturalmente
          // fora do caminho para não aceitar versão fora do contrato inicial.
          continue;
        } else {
          await client.query(
            `INSERT INTO public.tenant_subscriptions
               (tenant_id, plan_slug, status, psp_subscription_id, psp_customer_id,
                trial_ends_at, billing_day, period_start, period_end, past_due_since,
                pending_plan_slug, pending_plan_at, cancel_at_period_end)
             VALUES ($1::uuid, $2::text, $3::text, NULL, NULL, NULL,
               CASE WHEN $2::text = 'free' THEN NULL
                    ELSE EXTRACT(DAY FROM (now() AT TIME ZONE 'America/Sao_Paulo'))::smallint END,
               NULL, NULL, NULL, NULL, NULL, false)`,
            [tenantId, plan, 'active'],
          );
        }
        await this.auditInsert(client, {
          actor,
          target: tenantId,
          tenant: tenantId,
          action: 'other',
          from: null,
          to: null,
          reason: `tenant_onboard_repaired:${piece}`,
        });
      }

      return 'onboarding-complete';
    });
  }
}
