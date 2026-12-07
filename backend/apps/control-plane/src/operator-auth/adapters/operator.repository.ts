import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { withControlPlaneAppRole } from '../../database/control-plane-app-role';
import { CONTROL_PLANE_DB, type NamedDatabase } from '../../database/database.tokens';
import type { OperatorRepository } from '../domain/ports';
import type { OperatorCredential, OperatorIdentity } from '../domain/types';

@Injectable()
export class PgOperatorRepository implements OperatorRepository {
  private readonly pool: Pool;

  constructor(@Inject(CONTROL_PLANE_DB) named: NamedDatabase) {
    this.pool = named.pool;
  }

  findSubByEmail(email: string): Promise<string | undefined> {
    return withControlPlaneAppRole(this.pool, undefined, async (client) => {
      const result = await client.query('SELECT control_plane.sub_por_email($1) AS sub', [email]);
      const value: unknown = result.rows[0]?.sub;
      return typeof value === 'string' ? value : undefined;
    });
  }

  findCredentialBySub(sub: string): Promise<OperatorCredential | undefined> {
    return withControlPlaneAppRole(this.pool, sub, async (client) => {
      const result = await client.query(
        'SELECT o.sub, o.password_hash, o.role, o.active FROM control_plane.operators o WHERE o.sub = $1',
        [sub],
      );
      const row = result.rows[0];
      if (row === undefined) return undefined;
      return {
        sub: row.sub,
        passwordHash: row.password_hash,
        role: row.role,
        active: row.active === true,
      };
    });
  }

  findIdentityBySub(sub: string): Promise<OperatorIdentity | undefined> {
    return withControlPlaneAppRole(this.pool, sub, async (client) => {
      const result = await client.query(
        'SELECT o.sub, o.role, o.active FROM control_plane.operators o WHERE o.sub = $1',
        [sub],
      );
      const row = result.rows[0];
      if (row === undefined) return undefined;
      return { sub: row.sub, role: row.role, active: row.active === true };
    });
  }
}
