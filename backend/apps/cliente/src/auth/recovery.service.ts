import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { CLIENTE_DB, type NamedDatabase } from '../database/database.tokens';
import { withClienteAppRole } from './cliente-app-role';
import { AuthFlowError } from './auth-flow-errors';
import type { DeliveryPort } from './delivery.port';
import { DELIVERY_PORT } from './delivery.port';
import { hashPassword } from './password-hasher';
import { revokeAllFamiliesForSub } from './refresh-service';

export const RECOVERY_TTL_SECONDS = 15 * 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const OWNER = /^[A-Za-z0-9_-]{1,128}$/;
const ORIGINS = ['convite', 'recuperacao'] as const;

export function hashRecoveryToken(opaque: string): string {
  return createHash('sha256').update(opaque).digest('hex');
}

export function generateOpaqueRecovery(): string {
  return randomBytes(32).toString('base64url');
}

export interface IntrospectedIntent {
  /** Usado só no cookie de UX; nunca no envelope de resposta. */
  readonly sub: string;
  readonly intentId: string;
  readonly origem: (typeof ORIGINS)[number];
  readonly expiraEm: string;
}

export interface IntentStatus {
  readonly origem: (typeof ORIGINS)[number];
  readonly estado: string;
  readonly expiraEm: string;
}

/** Emissão, leitura e consumo atômico do token opaco de recuperação (D-05). */
@Injectable()
export class RecoveryService {
  constructor(
    @Inject(CLIENTE_DB) private readonly db: NamedDatabase,
    @Inject(DELIVERY_PORT) private readonly delivery: DeliveryPort,
  ) {}

  /** 202 uniforme: e-mail inexistente não grava nada, mas recebe o mesmo corpo. */
  async request(email: string): Promise<void> {
    const opaque = generateOpaqueRecovery();
    const sub = await withClienteAppRole(this.db.pool, undefined, async (client) => {
      const result = await client.query('SELECT cliente.sub_por_email($1) AS sub', [email]);
      const value: unknown = result.rows[0]?.sub;
      return typeof value === 'string' ? value : null;
    });
    if (sub !== null) {
      await withClienteAppRole(this.db.pool, sub, async (client) => {
        const inserted = await client.query(
          `INSERT INTO cliente.auth_password_intents (sub, origem, estado, expira_em)
           VALUES ($1, 'recuperacao', 'ativo', now() + interval '15 minutes')
           RETURNING intent_id::text AS id`,
          [sub],
        );
        await client.query(
          `INSERT INTO cliente.auth_recovery_tokens
             (token_hash, intent_id, estado, expira_em, criado_em)
           VALUES ($1, $2, 'ativo', now() + interval '15 minutes', now())`,
          [hashRecoveryToken(opaque), inserted.rows[0].id],
        );
      });
    }
    // Link relativo: nenhum Host header ou URL de aplicação é inventado.
    await this.delivery.deliver({
      email,
      link: `/definir-senha?origem=recuperacao&token=${opaque}`,
    });
  }

  async introspect(token: string): Promise<IntrospectedIntent> {
    const hash = hashRecoveryToken(token);
    const sub = await this.resolveSub(hash);
    if (sub === null) throw new AuthFlowError('intent-invalid', 410, 'token');
    return withClienteAppRole(this.db.pool, sub, async (client) => {
      const found = await client.query(
        `SELECT r.estado, r.expira_em, i.sub, i.intent_id::text AS id, i.origem
         FROM cliente.auth_recovery_tokens AS r
         JOIN cliente.auth_password_intents AS i ON i.intent_id = r.intent_id
         WHERE r.token_hash = $1`,
        [hash],
      );
      const row = found.rows[0] as
        | { estado: string; expira_em: Date; sub: string; id: string; origem: string }
        | undefined;
      if (row === undefined) throw new AuthFlowError('intent-invalid', 410, 'token');
      if (row.estado !== 'ativo') throw new AuthFlowError('intent-used', 410, 'token');
      if (new Date(row.expira_em).getTime() <= Date.now()) {
        throw new AuthFlowError('intent-expired', 410, 'token');
      }
      return {
        sub: row.sub,
        intentId: row.id,
        origem: ORIGINS.includes(row.origem as (typeof ORIGINS)[number])
          ? (row.origem as (typeof ORIGINS)[number])
          : 'recuperacao',
        expiraEm: new Date(row.expira_em).toISOString(),
      };
    });
  }

  async status(sub: string, origem: string, intentId: string): Promise<IntentStatus> {
    if (!OWNER.test(sub) || !ORIGINS.includes(origem as (typeof ORIGINS)[number]) || !UUID.test(intentId)) {
      throw new AuthFlowError('intent-invalid', 410);
    }
    return withClienteAppRole(this.db.pool, sub, async (client) => {
      const found = await client.query(
        `SELECT origem, estado, expira_em FROM cliente.auth_password_intents
         WHERE intent_id = $1 AND sub = $2 AND origem = $3`,
        [intentId, sub, origem],
      );
      const row = found.rows[0] as { origem: string; estado: string; expira_em: Date } | undefined;
      if (row === undefined) throw new AuthFlowError('intent-invalid', 410);
      return {
        origem: row.origem as (typeof ORIGINS)[number],
        estado: row.estado,
        expiraEm: new Date(row.expira_em).toISOString(),
      };
    });
  }

  /** Consumo atômico: hash da senha, uso do token, intenção e famílias na mesma transação. */
  async setPassword(intentId: string, token: string, password: string): Promise<void> {
    const hash = hashRecoveryToken(token);
    const sub = await this.resolveSub(hash);
    if (sub === null) throw new AuthFlowError('intent-invalid', 410, 'token');
    await withClienteAppRole(this.db.pool, sub, async (client) => {
      const found = await client.query(
        'SELECT intent_id::text AS id, estado, expira_em FROM cliente.auth_recovery_tokens WHERE token_hash = $1',
        [hash],
      );
      const row = found.rows[0] as
        | { id: string; estado: string; expira_em: Date }
        | undefined;
      if (row === undefined || row.id !== intentId) {
        throw new AuthFlowError('intent-invalid', 410, 'token');
      }
      if (row.estado !== 'ativo') throw new AuthFlowError('intent-used', 410, 'token');
      if (new Date(row.expira_em).getTime() <= Date.now()) {
        throw new AuthFlowError('intent-expired', 410, 'token');
      }
      const consumed = await client.query(
        `UPDATE cliente.auth_recovery_tokens
         SET estado = 'usado', consumido_em = now()
         WHERE token_hash = $1 AND estado = 'ativo' AND expira_em > now()
         RETURNING intent_id`,
        [hash],
      );
      if (consumed.rowCount !== 1) throw new AuthFlowError('intent-invalid', 410, 'token');

      const passwordHash = await hashPassword(password);
      await client.query('UPDATE cliente.credenciais SET password_hash = $1 WHERE sub = $2', [
        passwordHash,
        sub,
      ]);
      await client.query(
        `UPDATE cliente.auth_password_intents
         SET estado = 'usado', consumido_em = now()
         WHERE intent_id = $1 AND estado = 'ativo'`,
        [intentId],
      );
      const pending = await client.query(
        `SELECT intent_id FROM cliente.auth_password_intents
         WHERE sub = $1 AND estado = 'ativo' AND intent_id <> $2`,
        [sub, intentId],
      );
      const pendingIds = pending.rows.map((row: { intent_id: string }) => row.intent_id);
      if (pendingIds.length > 0) {
        await client.query(
          "UPDATE cliente.auth_recovery_tokens SET estado = 'revogado' WHERE intent_id = ANY($1::uuid[])",
          [pendingIds],
        );
        await client.query(
          "UPDATE cliente.auth_password_intents SET estado = 'revogado' WHERE intent_id = ANY($1::uuid[])",
          [pendingIds],
        );
      }
      await revokeAllFamiliesForSub(client);
    });
  }

  private async resolveSub(hash: string): Promise<string | null> {
    return withClienteAppRole(this.db.pool, undefined, async (client) => {
      const result = await client.query('SELECT cliente.sub_por_hash_recovery($1) AS sub', [hash]);
      const value: unknown = result.rows[0]?.sub;
      return typeof value === 'string' ? value : null;
    });
  }
}

