import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Pool, PoolClient } from 'pg';
import {
  decideRefreshTransition,
  generateOpaqueRefresh,
  hashRefreshToken,
} from '@security/refresh-token';
import { withControlPlaneAppRole } from '../../database/control-plane-app-role';
import { CONTROL_PLANE_DB, type NamedDatabase } from '../../database/database.tokens';
import type { RefreshRepository, RotateRefreshOutcome } from '../domain/ports';
import type { IssuedRefresh } from '../domain/types';
async function revokeFamily(client: PoolClient, familyId: string): Promise<void> {
  await client.query(
    [
      'INSERT INTO control_plane.operator_revocations (jti, sub, motivo)',
      ' SELECT jti::text, sub, \'refresh-reuse\' FROM control_plane.operator_refresh_tokens WHERE family_id = $1',
      ' ON CONFLICT DO NOTHING',
    ].join(' '),
    [familyId],
  );
  await client.query(
    "UPDATE control_plane.operator_refresh_families SET estado = 'revogado', revogado_em = now() WHERE family_id = $1 AND estado <> 'revogado'",
    [familyId],
  );
  await client.query(
    "UPDATE control_plane.operator_refresh_tokens SET estado = 'revogado' WHERE family_id = $1 AND estado <> 'revogado'",
    [familyId],
  );
}

@Injectable()
export class PgRefreshRepository implements RefreshRepository {
  private readonly pool: Pool;

  constructor(@Inject(CONTROL_PLANE_DB) named: NamedDatabase) {
    this.pool = named.pool;
  }

  issue(
    sub: string,
    ttlSeconds: number,
    options?: { rehashPasswordTo?: string },
  ): Promise<IssuedRefresh> {
    return withControlPlaneAppRole(this.pool, sub, async (client) => {
      if (options?.rehashPasswordTo !== undefined) {
        await client.query(
          'UPDATE control_plane.operators SET password_hash = $1, updated_at = now() WHERE sub = $2',
          [options.rehashPasswordTo, sub],
        );
      }
      const identity = await client.query(
        'SELECT role FROM control_plane.operators WHERE sub = $1 AND active',
        [sub],
      );
      const identityRow = identity.rows[0];
      if (identityRow === undefined) throw new Error('operator-invalid-credentials');

      const refreshToken = generateOpaqueRefresh();
      const tokenHash = hashRefreshToken(refreshToken);
      const familyId = randomUUID();
      const jti = randomUUID();
      await client.query(
        "INSERT INTO control_plane.operator_refresh_families (family_id, sub, estado) VALUES ($1, $2, 'ativo')",
        [familyId, sub],
      );
      await client.query(
        [
          'INSERT INTO control_plane.operator_refresh_tokens',
          ' (token_hash, family_id, sub, jti, estado, expira_em)',
          " VALUES ($1, $2, $3, $4, 'ativo', now() + ($5 || ' seconds')::interval)",
        ].join(' '),
        [tokenHash, familyId, sub, jti, String(ttlSeconds)],
      );
      return {
        refreshToken,
        tokenHash,
        familyId,
        jti,
        sub,
        role: identityRow.role,
        // Login NUNCA nasce aal2: o segundo fator é da sessão, provado no verify.
        mfa: false,
      };
    });
  }

  rotate(opaqueTokenHash: string, ttlSeconds: number): Promise<RotateRefreshOutcome> {
    return withControlPlaneAppRole(this.pool, undefined, async (client) => {
      const resolved = await client.query(
        'SELECT control_plane.sub_por_hash_refresh($1) AS sub',
        [opaqueTokenHash],
      );
      const sub: unknown = resolved.rows[0]?.sub;
      if (typeof sub !== 'string') return { kind: 'failed', reason: 'invalid' };
      await client.query("SELECT set_config('app.control_plane_sub', $1, true)", [sub]);

      const found = await client.query(
        'SELECT family_id, jti, estado, expira_em FROM control_plane.operator_refresh_tokens WHERE token_hash = $1',
        [opaqueTokenHash],
      );
      const row = found.rows[0];
      const transition = decideRefreshTransition({
        found: row !== undefined,
        estado: row?.estado,
        expired: row === undefined ? false : new Date(row.expira_em).getTime() <= Date.now(),
      });
      if (transition !== 'rotate') {
        if ((transition === 'reuse' || transition === 'family-revoked') && row !== undefined) {
          await revokeFamily(client, row.family_id);
        }
        return { kind: 'failed', reason: transition };
      }
      if (row === undefined) return { kind: 'failed', reason: 'invalid' };

      const rotated = await client.query(
        [
          'UPDATE control_plane.operator_refresh_tokens SET estado = $2, usado_em = now()',
          " WHERE token_hash = $1 AND estado = 'ativo' RETURNING family_id",
        ].join(' '),
        [opaqueTokenHash, 'usado'],
      );
      if (rotated.rowCount !== 1) {
        await revokeFamily(client, row.family_id);
        return { kind: 'failed', reason: 'reuse' };
      }

      const identity = await client.query(
        'SELECT role FROM control_plane.operators WHERE sub = $1 AND active',
        [sub],
      );
      const identityRow = identity.rows[0];
      if (identityRow === undefined) {
        await revokeFamily(client, row.family_id);
        return { kind: 'failed', reason: 'invalid' };
      }
      // A prova de MFA é da FAMÍLIA/sessão, nunca de EXISTS(verified_at).
      const familyProof = await client.query(
        'SELECT mfa_verified_em FROM control_plane.operator_refresh_families WHERE family_id = $1',
        [row.family_id],
      );
      const mfa = familyProof.rows[0]?.mfa_verified_em != null;

      const refreshToken = generateOpaqueRefresh();
      const jti = randomUUID();
      await client.query(
        [
          'INSERT INTO control_plane.operator_refresh_tokens',
          ' (token_hash, family_id, sub, jti, estado, expira_em)',
          " VALUES ($1, $2, $3, $4, 'ativo', now() + ($5 || ' seconds')::interval)",
        ].join(' '),
        [hashRefreshToken(refreshToken), row.family_id, sub, jti, String(ttlSeconds)],
      );
      return {
        kind: 'issued',
        issued: {
          refreshToken,
          tokenHash: hashRefreshToken(refreshToken),
          familyId: row.family_id,
          jti,
          sub,
          role: identityRow.role,
          mfa,
        },
      };
    });
  }

  revokeFamilyByToken(opaqueTokenHash: string, sub: string): Promise<boolean> {
    return withControlPlaneAppRole(this.pool, undefined, async (client) => {
      const resolved = await client.query(
        'SELECT control_plane.sub_por_hash_refresh($1) AS sub',
        [opaqueTokenHash],
      );
      const owner: unknown = resolved.rows[0]?.sub;
      if (typeof owner !== 'string' || owner !== sub) return false;
      await client.query("SELECT set_config('app.control_plane_sub', $1, true)", [sub]);
      const found = await client.query(
        'SELECT family_id FROM control_plane.operator_refresh_tokens WHERE token_hash = $1',
        [opaqueTokenHash],
      );
      const familyId: unknown = found.rows[0]?.family_id;
      if (typeof familyId !== 'string') return false;
      await revokeFamily(client, familyId);
      return true;
    });
  }

  revokeJti(sub: string, jti: string, motivo: string): Promise<void> {
    return withControlPlaneAppRole(this.pool, sub, async (client) => {
      await client.query(
        'INSERT INTO control_plane.operator_revocations (jti, sub, motivo) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
        [jti, sub, motivo],
      );
    });
  }

  markMfaVerified(sub: string, accessJti: string): Promise<boolean> {
    return withControlPlaneAppRole(this.pool, sub, async (client) => {
      const result = await client.query(
        [
          'UPDATE control_plane.operator_refresh_families f',
          ' SET mfa_verified_em = COALESCE(f.mfa_verified_em, now())',
          ' WHERE f.family_id = (',
          '   SELECT t.family_id FROM control_plane.operator_refresh_tokens t',
          '   WHERE t.jti = $2 AND t.sub = $1',
          ' )',
        ].join(' '),
        [sub, accessJti],
      );
      return result.rowCount === 1;
    });
  }

  isMfaVerified(sub: string, accessJti: string | undefined): Promise<boolean> {
    if (accessJti === undefined) return Promise.resolve(false);
    return withControlPlaneAppRole(this.pool, sub, async (client) => {
      const result = await client.query(
        [
          'SELECT 1 FROM control_plane.operator_refresh_families f',
          ' JOIN control_plane.operator_refresh_tokens t ON t.family_id = f.family_id',
          ' WHERE t.jti = $2 AND t.sub = $1 AND f.mfa_verified_em IS NOT NULL',
        ].join(' '),
        [sub, accessJti],
      );
      return (result.rowCount ?? 0) > 0;
    });
  }
}
