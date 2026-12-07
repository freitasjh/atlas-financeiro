import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PgOperatorRepository } from '../src/operator-auth/adapters/operator.repository';
import { TransitionalPasswordVerifier } from '../src/operator-auth/adapters/password-transition.adapter';
import { PgRefreshRepository } from '../src/operator-auth/adapters/refresh.repository';
import { LoginOperatorUseCase } from '../src/operator-auth/application/login-operator.usecase';
import { OperatorAuthError } from '../src/operator-auth/domain/errors';
import { loadControlPlaneDatabaseUrl } from './support/env';
import { applyControlPlaneMigration, ensurePgcrypto } from './support/migrate';

const CONTROL_PLANE_URL = loadControlPlaneDatabaseUrl();
const TTL = { refreshTtlSeconds: 3600, mfaChallengeTtlSeconds: 300 };

describe.skipIf(!CONTROL_PLANE_URL)('login do operador em DB real (RF-03/D-02)', () => {
  let pool: Pool;
  let usecase: LoginOperatorUseCase;
  let pgcryptoAvailable = false;
  const prefix = `login-${randomUUID().slice(0, 8)}`;
  const A = randomUUID();
  const B = randomUUID();
  const LEGACY_PASSWORD = 'legada-12345';

  beforeAll(async () => {
    pool = new Pool({ connectionString: CONTROL_PLANE_URL });
    await applyControlPlaneMigration(pool);
    pgcryptoAvailable = await ensurePgcrypto(pool);
    if (pgcryptoAvailable) {
      await pool.query(
        `INSERT INTO control_plane.operators (sub, email, password_hash, role)
         VALUES ($1, $2, crypt($3, gen_salt('bf', 10)), 'super_admin')
         ON CONFLICT (sub) DO NOTHING`,
        [A, `${prefix}-a@atlas.test`, LEGACY_PASSWORD],
      );
      await pool.query(
        `INSERT INTO control_plane.operators (sub, email, password_hash, role)
         VALUES ($1, $2, crypt($3, gen_salt('bf', 10)), 'super_admin')
         ON CONFLICT (sub) DO NOTHING`,
        [B, `${prefix}-b@atlas.test`, LEGACY_PASSWORD],
      );
    }
    const named = {
      token: 'CONTROL_PLANE_DB',
      schema: 'control_plane',
      role: 'control_plane_app_role',
      url: CONTROL_PLANE_URL as string,
      pool,
    } as never;
    usecase = new LoginOperatorUseCase(
      new PgOperatorRepository(named),
      new TransitionalPasswordVerifier(named),
      new PgRefreshRepository(named),
      {
        issue: (input) => ({
          accessToken: `access-${input.sub}-${input.mfa ? 'aal2' : 'aal1'}`,
          expiresIn: 900,
        }),
      },
      TTL,
    );
  });

  afterAll(async () => {
    if (!pool) return;
    await pool.query('DELETE FROM control_plane.operator_refresh_tokens WHERE sub = ANY($1)', [[A, B]]);
    await pool.query('DELETE FROM control_plane.operator_refresh_families WHERE sub = ANY($1)', [[A, B]]);
    await pool.query('DELETE FROM control_plane.operators WHERE sub = ANY($1)', [[A, B]]);
    await pool.end();
  });

  it('whenLegacyBcryptLogin_thenRehashScryptPreservingSub', async (ctx) => {
    if (!pgcryptoAvailable) ctx.skip();
    const before = await pool.query('SELECT password_hash FROM control_plane.operators WHERE sub = $1', [A]);
    expect(before.rows[0].password_hash).toMatch(/^\$2[aby]\$/);

    const result = await usecase.execute({
      email: `${prefix}-a@atlas.test`,
      password: LEGACY_PASSWORD,
    });
    expect(result.accessToken).toContain(A);

    const after = await pool.query('SELECT sub, password_hash FROM control_plane.operators WHERE sub = $1', [A]);
    expect(after.rows[0].sub).toBe(A);
    expect(after.rows[0].password_hash).toMatch(/^scrypt\$ln=17,r=8,p=1\$/);

    const secondLogin = await usecase.execute({
      email: `${prefix}-a@atlas.test`,
      password: LEGACY_PASSWORD,
    });
    expect(secondLogin.accessToken).toContain(A);
    const afterSecond = await pool.query('SELECT password_hash FROM control_plane.operators WHERE sub = $1', [A]);
    expect(afterSecond.rows[0].password_hash).toBe(after.rows[0].password_hash);
  });

  it('whenWrongPasswordUnknownEmailOrInactive_thenSameErrorWithoutLeak', async (ctx) => {
    if (!pgcryptoAvailable) ctx.skip();
    const wrong = await usecase
      .execute({ email: `${prefix}-a@atlas.test`, password: 'errada' })
      .catch((error: unknown) => error);
    const unknown = await usecase
      .execute({ email: `${prefix}-nobody@atlas.test`, password: LEGACY_PASSWORD })
      .catch((error: unknown) => error);
    await pool.query('UPDATE control_plane.operators SET active = false WHERE sub = $1', [B]);
    const inactive = await usecase
      .execute({ email: `${prefix}-b@atlas.test`, password: LEGACY_PASSWORD })
      .catch((error: unknown) => error);
    await pool.query('UPDATE control_plane.operators SET active = true WHERE sub = $1', [B]);

    for (const error of [wrong, unknown, inactive]) {
      expect(error).toBeInstanceOf(OperatorAuthError);
      expect((error as OperatorAuthError).code).toBe('operator-invalid-credentials');
      expect((error as OperatorAuthError).message).toBe('operator-invalid-credentials');
      expect((error as OperatorAuthError).message).not.toMatch(/scrypt|\$2|@/);
    }
    const hash = await pool.query('SELECT password_hash FROM control_plane.operators WHERE sub = $1', [B]);
    expect(hash.rows[0].password_hash).toMatch(/^\$2[aby]\$/);
  });

  it('whenTwoOperatorsLogin_thenHashesMigrateIndependently', async (ctx) => {
    if (!pgcryptoAvailable) ctx.skip();
    await usecase.execute({ email: `${prefix}-b@atlas.test`, password: LEGACY_PASSWORD });
    const rows = await pool.query(
      'SELECT sub, password_hash FROM control_plane.operators WHERE sub = ANY($1) ORDER BY sub',
      [[A, B]],
    );
    expect(rows.rows.every((row: { password_hash: string }) => row.password_hash.startsWith('scrypt$'))).toBe(true);
    const families = await pool.query(
      'SELECT DISTINCT sub FROM control_plane.operator_refresh_families WHERE sub = ANY($1)',
      [[A, B]],
    );
    expect(new Set(families.rows.map((row: { sub: string }) => row.sub))).toEqual(new Set([A, B]));
  });
});
