import { randomUUID } from 'node:crypto';
import { hashRefreshToken } from '@security/refresh-token';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PgRefreshRepository } from '../src/operator-auth/adapters/refresh.repository';
import { DatabaseSessionStore } from '../src/auth/database-session-store';
import { loadControlPlaneDatabaseUrl } from './support/env';
import { applyControlPlaneMigration } from './support/migrate';

const CONTROL_PLANE_URL = loadControlPlaneDatabaseUrl();

describe.skipIf(!CONTROL_PLANE_URL)('refresh do operador em DB real (RF-04/D-04)', () => {
  let pool: Pool;
  let repository: PgRefreshRepository;
  const prefix = `op-${randomUUID().slice(0, 8)}`;
  const A = randomUUID();
  const B = randomUUID();

  beforeAll(async () => {
    pool = new Pool({ connectionString: CONTROL_PLANE_URL });
    await applyControlPlaneMigration(pool);
    for (const [sub, email] of [
      [A, `${prefix}-a@atlas.test`],
      [B, `${prefix}-b@atlas.test`],
    ]) {
      await pool.query(
        `INSERT INTO control_plane.operators (sub, email, password_hash, role)
         VALUES ($1, $2, 'scrypt$ln=17,r=8,p=1$aa$bb', 'super_admin')
         ON CONFLICT (sub) DO NOTHING`,
        [sub, email],
      );
    }
    repository = new PgRefreshRepository({
      token: 'CONTROL_PLANE_DB',
      schema: 'control_plane',
      role: 'control_plane_app_role',
      url: CONTROL_PLANE_URL as string,
      pool,
    } as never);
  });

  afterAll(async () => {
    if (!pool) return;
    await pool.query('DELETE FROM control_plane.operator_revocations WHERE sub = ANY($1)', [[A, B]]);
    await pool.query('DELETE FROM control_plane.operator_refresh_tokens WHERE sub = ANY($1)', [[A, B]]);
    await pool.query('DELETE FROM control_plane.operator_refresh_families WHERE sub = ANY($1)', [[A, B]]);
    await pool.query('DELETE FROM control_plane.operators WHERE sub = ANY($1)', [[A, B]]);
    await pool.end();
  });

  it('whenIssuedAndRotated_thenOnlyHashStoredAndFamilyPreserved', async () => {
    const first = await repository.issue(A, 3600);
    expect(first.refreshToken.split('.')).toHaveLength(1);
    const rotated = await repository.rotate(hashRefreshToken(first.refreshToken), 3600);
    expect(rotated.kind).toBe('issued');
    if (rotated.kind !== 'issued') return;
    expect(rotated.issued.familyId).toBe(first.familyId);
    expect(rotated.issued.refreshToken).not.toBe(first.refreshToken);

    const rows = await pool.query(
      'SELECT token_hash, estado FROM control_plane.operator_refresh_tokens WHERE family_id = $1 ORDER BY criado_em',
      [first.familyId],
    );
    expect(rows.rows.map((row: { estado: string }) => row.estado)).toEqual(['usado', 'ativo']);
    expect(rows.rows.map((row: { token_hash: string }) => row.token_hash)).not.toContain(first.refreshToken);
    expect(rows.rows[0].token_hash).toBe(hashRefreshToken(first.refreshToken));
  });

  it('whenUsedRefreshReplayed_thenFamilyAndJtisRevoked', async () => {
    const first = await repository.issue(A, 3600);
    await repository.rotate(hashRefreshToken(first.refreshToken), 3600);
    const replay = await repository.rotate(hashRefreshToken(first.refreshToken), 3600);
    expect(replay).toEqual({ kind: 'failed', reason: 'reuse' });

    const family = await pool.query(
      'SELECT estado FROM control_plane.operator_refresh_families WHERE family_id = $1',
      [first.familyId],
    );
    expect(family.rows[0].estado).toBe('revogado');
    const tokens = await pool.query(
      'SELECT estado FROM control_plane.operator_refresh_tokens WHERE family_id = $1',
      [first.familyId],
    );
    expect(tokens.rows.every((row: { estado: string }) => row.estado === 'revogado')).toBe(true);
    const revocations = await pool.query(
      "SELECT jti FROM control_plane.operator_revocations WHERE sub = $1 AND motivo = 'refresh-reuse'",
      [A],
    );
    expect(revocations.rowCount).toBeGreaterThan(0);
  });

  it('whenRestarted_thenRevocationSurvives', async () => {
    const first = await repository.issue(A, 3600);
    await repository.revokeFamilyByToken(hashRefreshToken(first.refreshToken), A);
    const restarted = new PgRefreshRepository({
      token: 'CONTROL_PLANE_DB',
      schema: 'control_plane',
      role: 'control_plane_app_role',
      url: CONTROL_PLANE_URL as string,
      pool,
    } as never);
    const outcome = await restarted.rotate(hashRefreshToken(first.refreshToken), 3600);
    expect(outcome).toEqual({ kind: 'failed', reason: 'family-revoked' });
  });

  it('whenLogoutByOwner_thenFamilyRevokedAndOtherOwnerUntouched', async () => {
    const a = await repository.issue(A, 3600);
    const b = await repository.issue(B, 3600);
    expect(await repository.revokeFamilyByToken(hashRefreshToken(a.refreshToken), A)).toBe(true);
    const familyA = await pool.query(
      'SELECT estado FROM control_plane.operator_refresh_families WHERE family_id = $1',
      [a.familyId],
    );
    const familyB = await pool.query(
      'SELECT estado FROM control_plane.operator_refresh_families WHERE family_id = $1',
      [b.familyId],
    );
    expect(familyA.rows[0].estado).toBe('revogado');
    expect(familyB.rows[0].estado).toBe('ativo');
    // dono diferente não revoga a família alheia
    expect(await repository.revokeFamilyByToken(hashRefreshToken(b.refreshToken), A)).toBe(false);
  });

  it('whenExpired_thenExpiredOutcome', async () => {
    const first = await repository.issue(A, 3600);
    await pool.query(
      "UPDATE control_plane.operator_refresh_tokens SET expira_em = now() - interval '1 minute' WHERE token_hash = $1",
      [hashRefreshToken(first.refreshToken)],
    );
    expect(await repository.rotate(hashRefreshToken(first.refreshToken), 3600)).toEqual({
      kind: 'failed',
      reason: 'expired',
    });
  });

  it('whenMfaProofMarked_thenOnlyLaterRotateEmitsAal2', async () => {
    const first = await repository.issue(A, 3600);
    expect(first.mfa).toBe(false);
    const rotated1 = await repository.rotate(hashRefreshToken(first.refreshToken), 3600);
    expect(rotated1.kind).toBe('issued');
    if (rotated1.kind !== 'issued') return;
    // Fator verificado (se existir) não promove: a prova é da família.
    expect(rotated1.issued.mfa).toBe(false);
    expect(await repository.markMfaVerified(A, rotated1.issued.jti)).toBe(true);
    expect(await repository.isMfaVerified(A, rotated1.issued.jti)).toBe(true);
    expect(await repository.isMfaVerified(B, rotated1.issued.jti)).toBe(false);
    const rotated2 = await repository.rotate(hashRefreshToken(rotated1.issued.refreshToken), 3600);
    expect(rotated2.kind).toBe('issued');
    if (rotated2.kind === 'issued') expect(rotated2.issued.mfa).toBe(true);
  });

  it('whenJtiRevoked_thenPersistedForOwnerOnly', async () => {
    const jti = randomUUID();
    await repository.revokeJti(A, jti, 'logout');
    const sessions = new DatabaseSessionStore({
      token: 'CONTROL_PLANE_DB',
      schema: 'control_plane',
      role: 'control_plane_app_role',
      url: CONTROL_PLANE_URL as string,
      pool,
    } as never);
    expect(await sessions.isRevoked(A, jti)).toBe(true);
    // RLS por app.control_plane_sub: B não enxerga a revogação de A.
    expect(await sessions.isRevoked(B, jti)).toBe(false);
    expect(await sessions.isActive(A)).toBe(true);
  });
});
