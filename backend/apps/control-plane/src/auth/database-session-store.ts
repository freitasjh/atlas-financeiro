import { Inject } from '@nestjs/common';
import type { Pool } from 'pg';
import { withControlPlaneAppRole } from '../database/control-plane-app-role';
import { CONTROL_PLANE_DB, type NamedDatabase } from '../database/database.tokens';
import type { SessionStore } from './session-store';

/** Store de produção: revogação e MFA persistem no DB, sob RLS do control-plane. */
export class DatabaseSessionStore implements SessionStore {
  private readonly pool: Pool;

  constructor(@Inject(CONTROL_PLANE_DB) named: NamedDatabase) {
    this.pool = named.pool;
  }

  async isRevoked(sub: string, jti: string | undefined): Promise<boolean> {
    if (!jti) return false;
    return withControlPlaneAppRole(this.pool, sub, async (client) => {
      const result = await client.query(
        'SELECT 1 FROM control_plane.operator_revocations WHERE jti = $1 AND sub = $2',
        [jti, sub],
      );
      return (result.rowCount ?? 0) > 0;
    });
  }

  async revoke(sub: string, jti: string, motivo = 'revogacao'): Promise<void> {
    await withControlPlaneAppRole(this.pool, sub, async (client) => {
      await client.query(
        'INSERT INTO control_plane.operator_revocations (jti, sub, motivo) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
        [jti, sub, motivo],
      );
    });
  }

  async hasMfa(sub: string, jti?: string): Promise<boolean> {
    if (!jti) return false;
    return withControlPlaneAppRole(this.pool, sub, async (client) => {
      const result = await client.query(
        [
          'SELECT 1 FROM control_plane.operator_refresh_families f',
          ' JOIN control_plane.operator_refresh_tokens t ON t.family_id = f.family_id',
          ' WHERE t.jti = $2 AND t.sub = $1 AND f.mfa_verified_em IS NOT NULL',
        ].join(' '),
        [sub, jti],
      );
      return (result.rowCount ?? 0) > 0;
    });
  }

  async isActive(sub: string): Promise<boolean> {
    return withControlPlaneAppRole(this.pool, sub, async (client) => {
      const result = await client.query(
        'SELECT active FROM control_plane.operators WHERE sub = $1',
        [sub],
      );
      return result.rows[0]?.active === true;
    });
  }
}
