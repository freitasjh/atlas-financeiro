import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Pool, PoolClient } from 'pg';
import { withControlPlaneAppRole } from '../../../../database/control-plane-app-role';
import { CONTROL_PLANE_DB, type NamedDatabase } from '../../../../database/database.tokens';
import { RecoveryCodeError } from '../../domain/errors';
import type { RecoveryCodeRepository } from '../../domain/ports';
import {
  findRecoveryMatch,
  normalizeRecoveryCode,
  recoveryCodeFromBytes,
} from '../../domain/recovery-codes';
import type {
  RecoveryCodeRow,
  RecoveryCodeSetIssued,
  RecoveryCodeStatus,
  RecoveryConsumeOutcome,
} from '../../domain/types';

/**
 * Reserva B transacional (SPEC §5.4): cada operação em 1 TX sob
 * `SET LOCAL ROLE` com GUC de sub. Falha esperada do consume retorna
 * outcome e COMITA contador+audit (espelho de 0083); erro técnico =
 * rollback total. Plaintext só no retorno de generate/regenerate; banco
 * guarda só sha256 hex. Trilha com ator = sub da sessão (p_actor).
 */
type Row = Record<string, unknown>;

function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === '23505'
  );
}

@Injectable()
export class PgRecoveryCodeRepository implements RecoveryCodeRepository {
  private readonly pool: Pool;

  constructor(@Inject(CONTROL_PLANE_DB) db: NamedDatabase) {
    this.pool = db.pool;
  }

  private async audit(
    client: PoolClient,
    sub: string,
    action: string,
    setId: string | null,
    sessionRef: string | null,
  ): Promise<void> {
    await client.query(
      `INSERT INTO control_plane.operator_recovery_audit (sub, action, set_id, session_ref)
       VALUES ($1::uuid, $2::text, $3::uuid, $4::text)`,
      [sub, action, setId, sessionRef],
    );
  }

  private async activeSetId(client: PoolClient, sub: string, lock: boolean): Promise<string | undefined> {
    const { rows } = await client.query(
      `SELECT id::text AS id FROM control_plane.operator_recovery_code_sets
       WHERE sub = $1::uuid AND revoked_at IS NULL
       ORDER BY created_at DESC, id DESC LIMIT 1${lock ? ' FOR UPDATE' : ''}`,
      [sub],
    );
    const id = (rows as Row[])[0]?.id;
    return typeof id === 'string' ? id : undefined;
  }

  private async resetAttempts(client: PoolClient, sub: string): Promise<void> {
    await client.query(
      `INSERT INTO control_plane.operator_recovery_attempts (sub, failed_count, locked_until)
       VALUES ($1::uuid, 0, NULL)
       ON CONFLICT (sub) DO UPDATE SET failed_count = 0, locked_until = NULL`,
      [sub],
    );
  }

  /** Emite set + 10 códigos (só hash no banco) + audit, na TX corrente. */
  private async issueCodes(
    client: PoolClient,
    sub: string,
    action: 'generate' | 'regenerate',
  ): Promise<RecoveryCodeSetIssued> {
    const { rows } = await client.query(
      `INSERT INTO control_plane.operator_recovery_code_sets (sub)
       VALUES ($1::uuid) RETURNING id::text AS id`,
      [sub],
    );
    const setId = String((rows as Row[])[0]?.id);
    const codes: string[] = [];
    for (let i = 0; i < 10; i += 1) {
      const plaintext = recoveryCodeFromBytes(randomBytes(15));
      codes.push(plaintext);
      await client.query(
        `INSERT INTO control_plane.operator_recovery_codes (set_id, code_hash)
         VALUES ($1::uuid, $2::text)`,
        [setId, sha256Hex(normalizeRecoveryCode(plaintext))],
      );
    }
    await this.audit(client, sub, action, setId, null);
    return { setId, codes };
  }

  generate(sub: string): Promise<RecoveryCodeSetIssued> {
    return withControlPlaneAppRole(this.pool, sub, async (client) => {
      if ((await this.activeSetId(client, sub, false)) !== undefined) {
        throw new RecoveryCodeError('mfa-recovery-active-set-conflict', 409);
      }
      try {
        return await this.issueCodes(client, sub, 'generate');
      } catch (error) {
        // Índice único parcial é a autoridade do "1 set ativo" sob corrida.
        if (isUniqueViolation(error)) {
          throw new RecoveryCodeError('mfa-recovery-active-set-conflict', 409);
        }
        throw error;
      }
    });
  }

  status(sub: string): Promise<RecoveryCodeStatus> {
    return withControlPlaneAppRole(this.pool, sub, async (client) => {
      const setId = await this.activeSetId(client, sub, false);
      if (setId === undefined) {
        throw new RecoveryCodeError('mfa-recovery-no-active-set', 409);
      }
      const { rows } = await client.query(
        `SELECT id::text AS id, used_at FROM control_plane.operator_recovery_codes
         WHERE set_id = $1::uuid ORDER BY created_at, id`,
        [setId],
      );
      const codes = (rows as Row[]).map((row) => ({
        id: String(row.id),
        usedAt: row.used_at === null || row.used_at === undefined ? null : new Date(row.used_at as string).toISOString(),
      }));
      const remaining = codes.filter((code) => code.usedAt === null).length;
      // Whitelist exata: total/remaining/low + id e usedAt (0 hash/plaintext).
      return { total: 10, remaining, low: remaining <= 2, codes };
    });
  }

  regenerate(sub: string): Promise<RecoveryCodeSetIssued> {
    return withControlPlaneAppRole(this.pool, sub, async (client) => {
      const setId = await this.activeSetId(client, sub, true);
      if (setId === undefined) {
        throw new RecoveryCodeError('mfa-recovery-no-active-set', 409);
      }
      await client.query(
        `UPDATE control_plane.operator_recovery_code_sets SET revoked_at = now() WHERE id = $1::uuid`,
        [setId],
      );
      await this.resetAttempts(client, sub);
      return this.issueCodes(client, sub, 'regenerate');
    });
  }

  consume(sub: string, accessJti: string, rawCode: string): Promise<RecoveryConsumeOutcome> {
    return withControlPlaneAppRole(this.pool, sub, async (client) => {
      // Ordem congelada (§5.4, espelho de 0083): lock do set → lockout antes
      // do hash → normalização+sha256 → comparação sem early-exit →
      // UPDATE condicional → sucesso zera/promove ou falha comita contador.
      const setId = await this.activeSetId(client, sub, true);
      if (setId === undefined) {
        return { ok: false, error: 'mfa-recovery-no-active-set' };
      }

      const attemptsResult = await client.query(
        `SELECT failed_count, locked_until FROM control_plane.operator_recovery_attempts WHERE sub = $1::uuid`,
        [sub],
      );
      const attemptsRow = (attemptsResult.rows as Row[])[0];
      const failed = typeof attemptsRow?.failed_count === 'number' ? attemptsRow.failed_count : 0;
      const lockedUntil =
        attemptsRow?.locked_until === null || attemptsRow?.locked_until === undefined
          ? null
          : new Date(attemptsRow.locked_until as string);
      if (lockedUntil !== null && lockedUntil.getTime() > Date.now()) {
        await this.audit(client, sub, 'locked', setId, accessJti);
        return {
          ok: false,
          error: 'mfa-recovery-locked',
          retryAfterSeconds: Math.max(1, Math.ceil((lockedUntil.getTime() - Date.now()) / 1000)),
        };
      }

      const candidateHash = sha256Hex(normalizeRecoveryCode(rawCode));
      const codesResult = await client.query(
        `SELECT id::text AS id, code_hash, used_at FROM control_plane.operator_recovery_codes WHERE set_id = $1::uuid`,
        [setId],
      );
      const rows: RecoveryCodeRow[] = (codesResult.rows as Row[]).map((row) => ({
        id: String(row.id),
        codeHash: String(row.code_hash),
        usedAt: row.used_at === null || row.used_at === undefined ? null : new Date(row.used_at as string),
      }));
      const match = findRecoveryMatch(rows, candidateHash);

      if (match !== undefined) {
        const used = await client.query(
          `UPDATE control_plane.operator_recovery_codes SET used_at = now()
           WHERE id = $1::uuid AND used_at IS NULL RETURNING id`,
          [match.id],
        );
        if ((used.rowCount ?? 0) === 0) {
          // Perdedor da corrida ou reuso no set ativo: sem incrementar.
          await this.audit(client, sub, 'reuse-denied', setId, accessJti);
          return {
            ok: false,
            error: 'mfa-recovery-code-used',
            attemptsRemaining: Math.max(5 - failed, 0),
          };
        }
        await this.resetAttempts(client, sub);
        await this.audit(client, sub, 'consume', setId, accessJti);
        // Promoção da família do jti NA MESMA TX (molde refresh.repository).
        const promoted = await client.query(
          `UPDATE control_plane.operator_refresh_families f
           SET mfa_verified_em = COALESCE(f.mfa_verified_em, now())
           WHERE f.family_id = (
             SELECT t.family_id FROM control_plane.operator_refresh_tokens t
             WHERE t.jti = $2::uuid AND t.sub = $1::uuid
           )`,
          [sub, accessJti],
        );
        if ((promoted.rowCount ?? 0) !== 1) {
          // Sem família p/ o jti: erro técnico nomeado no filtro, rollback de
          // uso+contador+audit+promoção juntos (código não queima).
          throw new Error('mfa-recovery-promotion-failed');
        }
        const remainingResult = await client.query(
          `SELECT count(*)::int AS remaining FROM control_plane.operator_recovery_codes
           WHERE set_id = $1::uuid AND used_at IS NULL`,
          [setId],
        );
        return { ok: true, remaining: Number((remainingResult.rows as Row[])[0]?.remaining ?? 0) };
      }

      // Sem match no set ativo: usado só se o hash já usado é do mesmo dono
      // (incl. set revogado); inexistente/alheio é inválido uniforme.
      const usedResult = await client.query(
        `SELECT EXISTS (
           SELECT 1 FROM control_plane.operator_recovery_codes c
           JOIN control_plane.operator_recovery_code_sets s ON s.id = c.set_id
           WHERE s.sub = $1::uuid AND c.code_hash = $2::text AND c.used_at IS NOT NULL
         ) AS is_used`,
        [sub, candidateHash],
      );
      const isUsed = (usedResult.rows as Row[])[0]?.is_used === true;

      const newFailed = Math.min(failed + 1, 5);
      await client.query(
        `INSERT INTO control_plane.operator_recovery_attempts (sub, failed_count, locked_until)
         VALUES ($1::uuid, $2::int, CASE WHEN $2::int >= 5 THEN now() + interval '15 minutes' ELSE NULL END)
         ON CONFLICT (sub) DO UPDATE SET
           failed_count = EXCLUDED.failed_count,
           locked_until = CASE WHEN EXCLUDED.failed_count >= 5 THEN now() + interval '15 minutes' ELSE NULL END`,
        [sub, newFailed],
      );

      if (newFailed >= 5) {
        await this.audit(client, sub, 'locked', setId, accessJti);
        return { ok: false, error: 'mfa-recovery-locked', retryAfterSeconds: 900 };
      }
      await this.audit(client, sub, isUsed ? 'reuse-denied' : 'invalid', setId, accessJti);
      return {
        ok: false,
        error: isUsed ? 'mfa-recovery-code-used' : 'mfa-recovery-code-invalid',
        attemptsRemaining: 5 - newFailed,
      };
    });
  }
}
