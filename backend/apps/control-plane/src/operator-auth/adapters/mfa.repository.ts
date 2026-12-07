import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { withControlPlaneAppRole } from '../../database/control-plane-app-role';
import { CONTROL_PLANE_DB, type NamedDatabase } from '../../database/database.tokens';
import type { MfaRepository } from '../domain/ports';
import type { MfaFactorRecord } from '../domain/types';

type FactorRow = {
  sub: string;
  factor_id: string;
  secret_ciphertext: Buffer;
  iv: Buffer;
  tag: Buffer;
  key_id: string;
  algorithm: 'SHA1' | 'SHA256' | 'SHA512';
  digits: number;
  period: number;
  verified_at: Date | null;
  last_used_step: string | number | null;
};

function toRecord(row: FactorRow): MfaFactorRecord {
  return {
    sub: row.sub,
    factorId: row.factor_id,
    secretCiphertext: row.secret_ciphertext,
    iv: row.iv,
    tag: row.tag,
    keyId: row.key_id,
    algorithm: row.algorithm,
    digits: row.digits,
    period: row.period,
    verifiedAt: row.verified_at,
    lastUsedStep: row.last_used_step === null ? null : Number(row.last_used_step),
  };
}

const COLUMNS =
  'sub, factor_id, secret_ciphertext, iv, tag, key_id, algorithm, digits, period, verified_at, last_used_step';

@Injectable()
export class PgMfaRepository implements MfaRepository {
  private readonly pool: Pool;

  constructor(@Inject(CONTROL_PLANE_DB) named: NamedDatabase) {
    this.pool = named.pool;
  }

  listFactors(sub: string): Promise<MfaFactorRecord[]> {
    return withControlPlaneAppRole(this.pool, sub, async (client) => {
      const result = await client.query(
        `SELECT ${COLUMNS} FROM control_plane.operator_mfa_secrets WHERE sub = $1 ORDER BY criado_em`,
        [sub],
      );
      return (result.rows as FactorRow[]).map(toRecord);
    });
  }

  findFactor(sub: string, factorId: string): Promise<MfaFactorRecord | undefined> {
    return withControlPlaneAppRole(this.pool, sub, async (client) => {
      const result = await client.query(
        `SELECT ${COLUMNS} FROM control_plane.operator_mfa_secrets WHERE sub = $1 AND factor_id = $2`,
        [sub, factorId],
      );
      const row = result.rows[0] as FactorRow | undefined;
      return row === undefined ? undefined : toRecord(row);
    });
  }

  insertFactor(record: MfaFactorRecord): Promise<void> {
    return withControlPlaneAppRole(this.pool, record.sub, async (client) => {
      await client.query(
        [
          'INSERT INTO control_plane.operator_mfa_secrets',
          ' (sub, factor_id, secret_ciphertext, iv, tag, key_id, algorithm, digits, period, verified_at, last_used_step)',
          ' VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)',
        ].join(' '),
        [
          record.sub,
          record.factorId,
          record.secretCiphertext,
          record.iv,
          record.tag,
          record.keyId,
          record.algorithm,
          record.digits,
          record.period,
          record.verifiedAt,
          record.lastUsedStep,
        ],
      );
    });
  }

  claimStep(sub: string, factorId: string, step: number): Promise<boolean> {
    return withControlPlaneAppRole(this.pool, sub, async (client) => {
      const result = await client.query(
        [
          'UPDATE control_plane.operator_mfa_secrets SET last_used_step = $3',
          ' WHERE sub = $1 AND factor_id = $2',
          ' AND (last_used_step IS NULL OR last_used_step < $3)',
        ].join(' '),
        [sub, factorId, step],
      );
      return result.rowCount === 1;
    });
  }

  markVerified(sub: string, factorId: string): Promise<void> {
    return withControlPlaneAppRole(this.pool, sub, async (client) => {
      await client.query(
        'UPDATE control_plane.operator_mfa_secrets SET verified_at = now() WHERE sub = $1 AND factor_id = $2 AND verified_at IS NULL',
        [sub, factorId],
      );
    });
  }

  deleteUnverified(sub: string, factorId: string): Promise<boolean> {
    return withControlPlaneAppRole(this.pool, sub, async (client) => {
      const result = await client.query(
        'DELETE FROM control_plane.operator_mfa_secrets WHERE sub = $1 AND factor_id = $2 AND verified_at IS NULL',
        [sub, factorId],
      );
      return result.rowCount === 1;
    });
  }

  createChallenge(sub: string, factorId: string, ttlSeconds: number): Promise<string> {
    return withControlPlaneAppRole(this.pool, sub, async (client) => {
      const result = await client.query(
        [
          'INSERT INTO control_plane.operator_mfa_challenges (sub, factor_id, expira_em)',
          " VALUES ($1, $2, now() + ($3 || ' seconds')::interval) RETURNING id",
        ].join(' '),
        [sub, factorId, String(ttlSeconds)],
      );
      return result.rows[0].id;
    });
  }

  consumeChallenge(sub: string, factorId: string, challengeId: string): Promise<boolean> {
    return withControlPlaneAppRole(this.pool, sub, async (client) => {
      const result = await client.query(
        [
          'UPDATE control_plane.operator_mfa_challenges SET consumido_em = now()',
          ' WHERE id = $1 AND sub = $2 AND factor_id = $3',
          ' AND consumido_em IS NULL AND expira_em > now()',
        ].join(' '),
        [challengeId, sub, factorId],
      );
      return result.rowCount === 1;
    });
  }
}
