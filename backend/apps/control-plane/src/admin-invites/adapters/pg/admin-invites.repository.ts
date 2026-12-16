import { Inject, Injectable } from '@nestjs/common';
import type { Pool, PoolClient } from 'pg';
import { withControlPlaneAppRole } from '../../../database/control-plane-app-role';
import { CONTROL_PLANE_DB, type NamedDatabase } from '../../../database/database.tokens';
import { AdminInviteError, inviteFailed, rateLimited } from '../../domain/errors';
import type { AdminInviteRepository } from '../../domain/ports';
import type { CancelOutcome, RecordOutcome } from '../../domain/types';

/**
 * Reserva B transacional: réplicas parametrizadas dos corpos vigentes
 * (resolução de 0080, cota/registro de 0078, cancelamento de 0081) sob
 * `SET LOCAL ROLE control_plane_app_role`, com `p_actor` = `Principal.sub`
 * e locks por ator (registro) e por alvo (cancel, mesma chave da fatia 3).
 * Único ponto de SQL do módulo. Erro em qualquer passo = rollback.
 */

type Row = Record<string, unknown>;

const REQUESTED = 'tenant_onboard_invite_requested';
const CANCELLED = 'tenant_onboard_invite_cancelled';

function asCount(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(BigInt(String(value)));
  return parsed;
}

@Injectable()
export class PgAdminInviteRepository implements AdminInviteRepository {
  private readonly pool: Pool;

  constructor(@Inject(CONTROL_PLANE_DB) db: NamedDatabase) {
    this.pool = db.pool;
  }

  private async withActor<T>(actor: string, work: (client: PoolClient) => Promise<T>): Promise<T> {
    return withControlPlaneAppRole(this.pool, actor, work);
  }

  private async auditInsert(
    client: PoolClient,
    row: { actor: string; target: string; reason: string },
  ): Promise<void> {
    await client.query(
      `INSERT INTO public.admin_audit (actor_id, target_id, tenant_id, action, from_value, to_value, reason)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::text, $5::text, $6::text, $7::text)`,
      [row.actor, row.target, null, 'other', null, null, row.reason],
    );
  }

  private async inviteConsumption(client: PoolClient, actor: string): Promise<number> {
    const { rows } = await client.query(
      `SELECT count(*)::int AS n
       FROM public.admin_audit AS a
       WHERE a.actor_id = $1::uuid
         AND a.action = $2::text
         AND a.reason = $3::text
         AND a.at > now() - interval '1 hour'`,
      [actor, 'other', REQUESTED],
    );
    return asCount((rows as Row[])[0]?.n);
  }

  async resolveEmail(email: string): Promise<string | null> {
    // Leitura sob o papel da app; ator não participa (resolução neutra de 0080:
    // apaga soft-deleted do resultado, mantém banidos resolvendo).
    return withControlPlaneAppRole(this.pool, undefined, async (client) => {
      const { rows } = await client.query(
        `SELECT u.id::text AS id
         FROM auth.users AS u
         WHERE lower(u.email) = lower(btrim($1::text))
           AND u.deleted_at IS NULL
         ORDER BY u.created_at, u.id
         LIMIT 1`,
        [email],
      );
      const row = (rows as Row[])[0];
      return row ? String(row.id) : null;
    });
  }

  async remainingQuota(actor: string): Promise<number> {
    return this.withActor(actor, async (client) => {
      const used = await this.inviteConsumption(client, actor);
      return Math.max(20 - used, 0);
    });
  }

  async recordInvite(actor: string, targetUserId: string): Promise<RecordOutcome> {
    return this.withActor(actor, async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))', [
        `admin-invites:record:${actor}`,
      ]);

      const profile = await client.query(
        'SELECT 1 FROM public.profiles AS p WHERE p.id = $1::uuid',
        [targetUserId],
      );
      if ((profile.rows as Row[]).length === 0) throw inviteFailed();

      const liveTenant = await client.query(
        `SELECT 1 FROM public.tenants AS t
         WHERE t.owner_user_id = $1::uuid AND t.subscription_status <> $2::text
         LIMIT 1`,
        [targetUserId, 'canceled'],
      );
      if ((liveTenant.rows as Row[]).length > 0) return 'noop';

      const retry = await client.query(
        `SELECT 1 FROM public.admin_audit AS a
         WHERE a.actor_id = $1::uuid
           AND a.target_id = $2::uuid
           AND a.action = $3::text
           AND a.reason = $4::text
           AND a.at > now() - interval '60 minutes'
           AND NOT EXISTS (
             SELECT 1 FROM public.admin_audit AS c
             WHERE c.actor_id = a.actor_id
               AND c.target_id = a.target_id
               AND c.action = $3::text
               AND c.reason = $5::text
               AND c.at > a.at
           )
         LIMIT 1`,
        [actor, targetUserId, 'other', REQUESTED, CANCELLED],
      );
      if ((retry.rows as Row[]).length > 0) return 'noop';

      if ((await this.inviteConsumption(client, actor)) >= 20) throw rateLimited();

      await this.auditInsert(client, { actor, target: targetUserId, reason: REQUESTED });
      return 'recorded';
    });
  }

  async cancelInvite(actor: string, targetUserId: string): Promise<CancelOutcome> {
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
        throw new AdminInviteError('invite-not-pending', 409);
      }

      const requested = await client.query(
        `SELECT max(a.at) AS requested_at
         FROM public.admin_audit AS a
         WHERE a.target_id = $1::uuid AND a.action = $2::text AND a.reason = $3::text`,
        [targetUserId, 'other', REQUESTED],
      );
      const requestedAt = (requested.rows as Row[])[0]?.requested_at;
      if (requestedAt === null || requestedAt === undefined) return 'none';

      const cancelled = await client.query(
        `SELECT 1 FROM public.admin_audit AS c
         WHERE c.target_id = $1::uuid AND c.action = $2::text AND c.reason = $3::text AND c.at > $4::timestamptz
         LIMIT 1`,
        [targetUserId, 'other', CANCELLED, requestedAt],
      );
      if ((cancelled.rows as Row[]).length > 0) {
        // Continuação (D-03): cancel já gravado em tentativa anterior; o
        // delete no Auth completa sem segunda trilha.
        return 'continued';
      }

      await this.auditInsert(client, { actor, target: targetUserId, reason: CANCELLED });
      return 'canceled';
    });
  }
}
