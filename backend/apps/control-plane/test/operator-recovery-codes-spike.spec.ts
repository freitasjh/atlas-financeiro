import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { hashRefreshToken } from '@security/refresh-token';
import request from 'supertest';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { verdictFromOperatorSession } from '../../../../frontend/src/internal/guard/operator-gate';
import { AppModule } from '../src/app.module';
import { CONTROL_PLANE_DB } from '../src/database/database.tokens';
import { PgOperatorRepository } from '../src/operator-auth/adapters/operator.repository';
import { PgRefreshRepository } from '../src/operator-auth/adapters/refresh.repository';
import { ReadOperatorSessionUseCase } from '../src/operator-auth/application/read-operator-session.usecase';
import { loadControlPlaneDatabaseUrl } from './support/env';
import { applyControlPlaneMigration } from './support/migrate';
import { configureEnv, createTestApp, signToken, type TestEnv } from './support/setup';

/**
 * SPIKE S-E1 (RF-01): matriz do verify absorvido contra `GET /auth/session`
 * real (PG local) + veredito puro do gate, diffada contra a ordem legada de
 * `supabase/functions/verify-operator/core.ts:190-215` e o mapa de
 * SPEC §5.3. Caracteriza o comportamento OBSERVADO; divergência vs mapa é
 * registrada como achado, nunca escondida. Sem afirmação de produção (E2).
 * S-E2/S-E3 vivem no IT de ciclo (promote+rotate, rollback, concorrência).
 */
const CONTROL_PLANE_URL = loadControlPlaneDatabaseUrl();

function frontendInternalDir(): string {
  return path.resolve(__dirname, '../../../../frontend/src/internal');
}

describe.skipIf(!CONTROL_PLANE_URL)('spike S-E1: verify absorvido no /auth/session (RF-01)', () => {
  let app: INestApplication;
  let pool: Pool;
  let env: TestEnv;
  const subs: string[] = [];

  async function createOperator(input: {
    role: string;
    active: boolean;
    mfaVerified: boolean;
  }): Promise<{ sub: string; jti: string }> {
    const sub = randomUUID();
    subs.push(sub);
    await pool.query(
      `INSERT INTO control_plane.operators (sub, email, password_hash, role, active)
       VALUES ($1, $2, 'scrypt$ln=17,r=8,p=1$aa$bb', $3, $4)`,
      [sub, `spike-${sub.slice(0, 8)}@atlas.test`, input.role, input.active],
    );
    const familyId = randomUUID();
    const jti = randomUUID();
    await pool.query(
      `INSERT INTO control_plane.operator_refresh_families (family_id, sub, estado, mfa_verified_em)
       VALUES ($1, $2, 'ativo', $3)`,
      [familyId, sub, input.mfaVerified ? new Date() : null],
    );
    await pool.query(
      `INSERT INTO control_plane.operator_refresh_tokens (token_hash, family_id, sub, jti, estado, expira_em)
       VALUES ($1, $2, $3, $4, 'ativo', now() + interval '1 hour')`,
      [hashRefreshToken(randomBytes(24).toString('hex')), familyId, sub, jti],
    );
    return { sub, jti };
  }

  beforeAll(async () => {
    env = configureEnv();
    process.env.CONTROL_PLANE_DATABASE_URL = CONTROL_PLANE_URL as string;
    process.env.CONTROL_PLANE_MFA_KEYS = JSON.stringify({ k1: randomBytes(32).toString('base64') });
    process.env.CONTROL_PLANE_MFA_ACTIVE_KEY_ID = 'k1';
    pool = new Pool({ connectionString: CONTROL_PLANE_URL });
    await applyControlPlaneMigration(pool);
    app = await createTestApp(AppModule, CONTROL_PLANE_DB, {
      token: CONTROL_PLANE_DB,
      schema: 'control_plane',
      role: 'control_plane_app_role',
      url: CONTROL_PLANE_URL,
      pool,
      probe: async () => true,
    });
  });

  afterAll(async () => {
    await app?.close();
    if (!pool) return;
    await pool.query('DELETE FROM control_plane.operator_revocations WHERE sub = ANY($1)', [subs]);
    await pool.query('DELETE FROM control_plane.operator_refresh_tokens WHERE sub = ANY($1)', [subs]);
    await pool.query('DELETE FROM control_plane.operator_refresh_families WHERE sub = ANY($1)', [subs]);
    await pool.query('DELETE FROM control_plane.operators WHERE sub = ANY($1)', [subs]);
    await pool.end();
  });

  const verdictOf = (
    status: number | null,
    body: unknown,
  ): string => {
    const verdict = verdictFromOperatorSession(status, body);
    return verdict.state;
  };

  it('whenNoSession_then401AndGateUnauthenticated', async () => {
    const response = await request(app.getHttpServer()).get('/auth/session').expect(401);
    expect(verdictOf(401, response.body)).toBe('unauthenticated');
  });

  it('whenAal1Session_thenSnapshot200AndGateMfaRequired', async () => {
    const { sub, jti } = await createOperator({ role: 'super_admin', active: true, mfaVerified: false });
    const token = signToken(env, { sub, role: 'super_admin', mfa: false, jti });
    const response = await request(app.getHttpServer())
      .get('/auth/session')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(response.body.data).toMatchObject({ id: sub, role: 'super_admin', mfa: false, aal: 'aal1' });
    expect(verdictOf(200, response.body.data)).toBe('mfa-required');
  });

  it('whenWrongRole_thenSnapshot200AndGateDeniedClientSide', async () => {
    const { sub, jti } = await createOperator({ role: 'operator', active: true, mfaVerified: false });
    const token = signToken(env, { sub, role: 'operator', mfa: false, jti });
    const response = await request(app.getHttpServer())
      .get('/auth/session')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(response.body.data.role).toBe('operator');
    expect(verdictOf(200, response.body.data)).toBe('denied');
  });

  it('whenSuperAdminWithVerifiedFamily_thenGateOperator', async () => {
    const { sub, jti } = await createOperator({ role: 'super_admin', active: true, mfaVerified: true });
    const token = signToken(env, { sub, role: 'super_admin', mfa: true, jti });
    const response = await request(app.getHttpServer())
      .get('/auth/session')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(response.body.data).toMatchObject({ mfa: true, aal: 'aal2' });
    expect(verdictOf(200, response.body.data)).toBe('operator');
  });

  it('whenInactive_thenGuardDenies403AndGateDenied_useCaseAlone401', async () => {
    const { sub, jti } = await createOperator({ role: 'super_admin', active: false, mfaVerified: true });
    const token = signToken(env, { sub, role: 'super_admin', mfa: true, jti });
    // HTTP real: AuthGuard (DatabaseSessionStore.isActive=false) nega 403 antes
    // do use case. Gate: 403 -> denied (mesmo veredito do 403 operator-inactive
    // legado). ACHADO vs mapa §5.3 (previa 401/unauthenticated): ver handoff.
    const response = await request(app.getHttpServer())
      .get('/auth/session')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
    expect(verdictOf(403, response.body)).toBe('denied');
    // Camada use case isolada (como prevê §5.3): inactive -> 401 nomeado.
    const named = { token: 'CONTROL_PLANE_DB', schema: 'control_plane', role: 'control_plane_app_role', url: CONTROL_PLANE_URL, pool } as never;
    const useCase = new ReadOperatorSessionUseCase(new PgOperatorRepository(named), new PgRefreshRepository(named));
    await expect(useCase.execute(sub, jti)).rejects.toMatchObject({ code: 'operator-session-denied', status: 401 });
  });

  it('whenIdentityAbsent_readFailsClosedAndGateDenies_neverFirstAccess', async () => {
    const token = signToken(env, { sub: randomUUID(), role: 'super_admin', mfa: true, jti: randomUUID() });
    const response = await request(app.getHttpServer())
      .get('/auth/session')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
    const verdict = verdictFromOperatorSession(403, response.body);
    expect(verdict.state).toBe('denied');
    expect(verdict.state).not.toBe('first-access');
  });

  it('whenFrontendScanned_thenLegacyVerifyServiceHasNoRuntimeConsumer', () => {
    const dir = frontendInternalDir();
    expect(existsSync(path.join(dir, 'data', 'verify-operator.service.ts'))).toBe(false);
    expect(existsSync(path.join(dir, 'data', 'verify-operator.service.spec.ts'))).toBe(false);
    // RF-11 removeu service+spec (substituta: verifyInternalOperator sobre
    // GET /auth/session). Consumidor vivo seria import nos arquivos do gate.
    const offenders: string[] = [];
    const files = [
      'data/internal-client.ts',
      'data/operator-runtime.ts',
      'guard/operator-gate.ts',
    ];
    for (const file of files) {
      const full = path.join(dir, file);
      if (!existsSync(full)) continue;
      const source = readFileSync(full, 'utf8');
      if (/createVerifyOperatorService|from\s+['"][^'"]*verify-operator\.service['"]/.test(source)) {
        offenders.push(file);
      }
    }
    expect(offenders).toEqual([]);
  });
});
