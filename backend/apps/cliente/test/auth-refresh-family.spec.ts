import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { withClienteAppRole } from '../src/auth/cliente-app-role';
import { hashRefreshToken, revokeAllFamiliesForSub } from '../src/auth/refresh-service';
import { loadB2Env } from './support/b2-gate';
import { applyClienteMigration } from './support/migrate';
import { applyAuthFlowsMigration, cleanupAuthFlows } from './support/auth-flows-fixture';

const PREFIX = `family-${randomUUID().slice(0, 8)}`;
const A = `${PREFIX}-a`;
const B = `${PREFIX}-b`;

async function seedFamily(pool: Pool, sub: string, family: string): Promise<void> {
  await withClienteAppRole(pool, sub, async (client) => {
    await client.query(
      `INSERT INTO cliente.refresh_tokens (sub, token_hash, family_id, jti, estado, expira_em)
       VALUES ($1, $2, $3, $4, 'ativo', now() + interval '1 hour')`,
      [sub, hashRefreshToken(`${family}-token`), family, `${family}-jti`],
    );
  });
}

describe('auth-flows — revogação de famílias por sub (RF-08)', () => {
  let pool: Pool;

  beforeAll(async () => {
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
    pool = new Pool({ connectionString: b2.CLIENTE_DATABASE_URL });
    await applyClienteMigration(pool);
    await applyAuthFlowsMigration(pool);
    await seedFamily(pool, A, `${PREFIX}-a1`);
    await seedFamily(pool, A, `${PREFIX}-a2`);
    await seedFamily(pool, B, `${PREFIX}-b1`);
  });

  afterAll(async () => {
    await cleanupAuthFlows(pool, PREFIX);
    await pool.end();
  });

  it('whenOwnerChangesPassword_thenOnlyOwnerFamiliesAreRevoked', async () => {
    await withClienteAppRole(pool, A, (client) => revokeAllFamiliesForSub(client));
    const rows = await pool.query(
      'SELECT sub, family_id, estado FROM cliente.refresh_tokens WHERE family_id LIKE $1',
      [`${PREFIX}%`],
    );
    const byFamily = new Map(rows.rows.map((row: { family_id: string; estado: string }) => [row.family_id, row.estado]));
    expect(byFamily.get(`${PREFIX}-a1`)).toBe('revogado');
    expect(byFamily.get(`${PREFIX}-a2`)).toBe('revogado');
    expect(byFamily.get(`${PREFIX}-b1`)).toBe('ativo');
    const revogacoes = await pool.query('SELECT sub FROM cliente.revogacoes WHERE sub = $1', [A]);
    expect(revogacoes.rowCount).toBeGreaterThanOrEqual(2);
    const crossed = await pool.query('SELECT sub FROM cliente.revogacoes WHERE sub = $1', [B]);
    expect(crossed.rowCount).toBe(0);
  });
});
