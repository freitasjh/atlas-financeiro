import { randomBytes, randomUUID } from 'node:crypto';
import { generateOpaqueRefresh, hashRefreshToken } from '@security/refresh-token';
import request from 'supertest';
import { Pool, type PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import {
  operatorRecoveryCodeConsumeEnvelope,
  operatorRecoveryCodeListEnvelope,
  operatorRecoveryCodeStatusEnvelope,
} from '@shared/v1';
import { AppModule } from '../src/app.module';
import { CONTROL_PLANE_DB } from '../src/database/database.tokens';
import { CONFIRMATION_TOKEN_FOR_TEST } from './support/recovery-fixture';
import { PgRecoveryCodeRepository } from '../src/operator-auth/recovery-codes/adapters/pg/recovery-codes.repository';
import { loadControlPlaneDatabaseUrl } from './support/env';
import { applyControlPlaneMigration, applyRecoveryCodesMigration } from './support/migrate';
import { configureEnv, createTestApp, signToken, type TestEnv } from './support/setup';

/**
 * IT do ciclo recovery-codes contra PG real local (RF-06..RF-10 + spikes
 * S-E2/S-E3): generate→status→regenerate→consume com promoção+rotate,
 * lockout, 2 donos, concorrência, rollback por falha forçada. Fixture
 * descartável; E2 aberto; D-06 BLOQUEADO; 0 afirmação de produção.
 */
const CONTROL_PLANE_URL = loadControlPlaneDatabaseUrl();
const BASE = '/auth/mfa/recovery-codes';

interface FamilyFixture {
  jti: string;
  refreshPlain: string;
  mfa: boolean;
}

describe.skipIf(!CONTROL_PLANE_URL)('recovery-codes HTTP+PG real: ciclo completo 2 donos (RF-06..RF-10)', () => {
  let app: INestApplication;
  let pool: Pool;
  let env: TestEnv;
  const subs: string[] = [];

  let subA = '';
  let subB = '';
  let subC = '';
  let subD = '';
  let famA!: FamilyFixture;
  let famAaal1!: FamilyFixture;
  let famB!: FamilyFixture;
  let famBaal1!: FamilyFixture;

  let codesA: string[] = [];
  let setA = '';
  let codesNew: string[] = [];
  let setNew = '';
  let codesNew2: string[] = [];
  let codesB: string[] = [];

  async function createOperator(role: string): Promise<string> {
    const sub = randomUUID();
    subs.push(sub);
    await pool.query(
      `INSERT INTO control_plane.operators (sub, email, password_hash, role, active)
       VALUES ($1, $2, 'scrypt$ln=17,r=8,p=1$aa$bb', $3, true)`,
      [sub, `rec-${sub.slice(0, 8)}@atlas.test`, role],
    );
    return sub;
  }

  async function createFamily(sub: string, verified: boolean): Promise<FamilyFixture> {
    const familyId = randomUUID();
    const jti = randomUUID();
    const refreshPlain = generateOpaqueRefresh();
    await pool.query(
      `INSERT INTO control_plane.operator_refresh_families (family_id, sub, estado, mfa_verified_em)
       VALUES ($1, $2, 'ativo', $3)`,
      [familyId, sub, verified ? new Date() : null],
    );
    await pool.query(
      `INSERT INTO control_plane.operator_refresh_tokens (token_hash, family_id, sub, jti, estado, expira_em)
       VALUES ($1, $2, $3, $4, 'ativo', now() + interval '1 hour')`,
      [hashRefreshToken(refreshPlain), familyId, sub, jti],
    );
    return { jti, refreshPlain, mfa: verified };
  }

  const tokenFor = (sub: string, role: string, fam: FamilyFixture): string =>
    signToken(env, { sub, role, mfa: fam.mfa, jti: fam.jti });

  async function countsFor(subsToCount: string[]): Promise<{
    sets: number;
    codes: number;
    attempts: number;
    audits: number;
    activeSets: number;
  }> {
    const sets = await pool.query(
      'SELECT count(*)::int AS n FROM control_plane.operator_recovery_code_sets WHERE sub = ANY($1)',
      [subsToCount],
    );
    const activeSets = await pool.query(
      `SELECT count(*)::int AS n FROM control_plane.operator_recovery_code_sets
       WHERE sub = ANY($1) AND revoked_at IS NULL`,
      [subsToCount],
    );
    const codes = await pool.query(
      `SELECT count(*)::int AS n FROM control_plane.operator_recovery_codes c
       JOIN control_plane.operator_recovery_code_sets s ON s.id = c.set_id WHERE s.sub = ANY($1)`,
      [subsToCount],
    );
    const attempts = await pool.query(
      'SELECT count(*)::int AS n FROM control_plane.operator_recovery_attempts WHERE sub = ANY($1)',
      [subsToCount],
    );
    const audits = await pool.query(
      'SELECT count(*)::int AS n FROM control_plane.operator_recovery_audit WHERE sub = ANY($1)',
      [subsToCount],
    );
    return {
      sets: sets.rows[0].n,
      activeSets: activeSets.rows[0].n,
      codes: codes.rows[0].n,
      attempts: attempts.rows[0].n,
      audits: audits.rows[0].n,
    };
  }

  beforeAll(async () => {
    env = configureEnv();
    process.env.CONTROL_PLANE_DATABASE_URL = CONTROL_PLANE_URL as string;
    process.env.CONTROL_PLANE_MFA_KEYS = JSON.stringify({ k1: randomBytes(32).toString('base64') });
    process.env.CONTROL_PLANE_MFA_ACTIVE_KEY_ID = 'k1';
    pool = new Pool({ connectionString: CONTROL_PLANE_URL });
    await applyControlPlaneMigration(pool);
    await applyRecoveryCodesMigration(pool);

    subA = await createOperator('super_admin');
    subB = await createOperator('super_admin');
    subC = await createOperator('operator');
    subD = await createOperator('super_admin');
    famA = await createFamily(subA, true);
    famAaal1 = await createFamily(subA, false);
    famB = await createFamily(subB, true);
    famBaal1 = await createFamily(subB, false);
    await createFamily(subC, false);
    await createFamily(subD, true);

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
    await pool.query('DELETE FROM control_plane.operator_recovery_audit WHERE sub = ANY($1)', [subs]);
    await pool.query('DELETE FROM control_plane.operator_revocations WHERE sub = ANY($1)', [subs]);
    await pool.query('DELETE FROM control_plane.operators WHERE sub = ANY($1)', [subs]);
    await pool.end();
  });

  const server = () => app.getHttpServer();
  const aMfa = () => tokenFor(subA, 'super_admin', famA);
  const aAal1 = () => tokenFor(subA, 'super_admin', famAaal1);
  const bMfa = () => tokenFor(subB, 'super_admin', famB);
  const bAal1 = () => tokenFor(subB, 'super_admin', famBaal1);

  it('whenGenerate_then10PlaintextOnceAndOnlySha256InDbWithCleanAudit', async () => {
    const response = await request(server())
      .post(`${BASE}/generate`)
      .set('Authorization', `Bearer ${aMfa()}`)
      .send({})
      .expect(200);
    expect(operatorRecoveryCodeListEnvelope.safeParse(response.body).success).toBe(true);
    setA = response.body.data.setId;
    codesA = response.body.data.codes;
    expect(codesA).toHaveLength(10);
    for (const code of codesA) expect(code).toMatch(/^[a-z2-7]{24}$/);

    const stored = await pool.query(
      'SELECT code_hash FROM control_plane.operator_recovery_codes WHERE set_id = $1',
      [setA],
    );
    expect(stored.rows).toHaveLength(10);
    for (const row of stored.rows) {
      expect(row.code_hash).toMatch(/^[0-9a-f]{64}$/);
      for (const plain of codesA) {
        expect(row.code_hash).not.toContain(plain);
        expect(plain).not.toContain(row.code_hash);
      }
    }
    const audit = await pool.query(
      `SELECT action, set_id, session_ref FROM control_plane.operator_recovery_audit
       WHERE sub = $1 AND action = 'generate'`,
      [subA],
    );
    expect(audit.rows).toHaveLength(1);
    expect(audit.rows[0].set_id).toBe(setA);
    expect(audit.rows[0].session_ref).toBeNull();
    expect(JSON.stringify(audit.rows)).not.toMatch(/code_hash|[a-z2-7]{24}/);
  });

  it('whenSecondGenerate_then409ConflictNoNewRows', async () => {
    const before = await countsFor([subA]);
    const response = await request(server())
      .post(`${BASE}/generate`)
      .set('Authorization', `Bearer ${aMfa()}`)
      .send({})
      .expect(409);
    expect(response.body).toEqual({ version: 'v1', error: 'mfa-recovery-active-set-conflict' });
    const after = await countsFor([subA]);
    expect(after.sets).toBe(before.sets);
    expect(after.codes).toBe(before.codes);
    expect(after.activeSets).toBe(1);
  });

  it('whenStatus_thenExactWhitelistNoHashNoPlaintext', async () => {
    const response = await request(server())
      .get(`${BASE}/status`)
      .set('Authorization', `Bearer ${aMfa()}`)
      .expect(200);
    expect(operatorRecoveryCodeStatusEnvelope.safeParse(response.body).success).toBe(true);
    expect(response.body.data.total).toBe(10);
    expect(response.body.data.remaining).toBe(10);
    expect(response.body.data.low).toBe(false);
    for (const entry of response.body.data.codes) {
      expect(Object.keys(entry).sort()).toEqual(['id', 'usedAt']);
      expect(entry.usedAt).toBeNull();
    }
    const serialized = JSON.stringify(response.body);
    expect(serialized).not.toContain('code_hash');
    expect(serialized).not.toContain('codeHash');
    for (const plain of codesA) expect(serialized).not.toContain(plain);
  });

  it('whenConsumeValid_thenPromotesFamilyRotateYieldsAal2AndStatusRemaining9', async () => {
    const response = await request(server())
      .post(`${BASE}/consume`)
      .set('Authorization', `Bearer ${aAal1()}`)
      .send({ code: codesA[0] })
      .expect(200);
    expect(operatorRecoveryCodeConsumeEnvelope.safeParse(response.body).success).toBe(true);
    expect(response.body.data).toEqual({ ok: true, remaining: 9 });

    const family = await pool.query(
      `SELECT f.mfa_verified_em FROM control_plane.operator_refresh_families f
       JOIN control_plane.operator_refresh_tokens t ON t.family_id = f.family_id
       WHERE t.jti = $1`,
      [famAaal1.jti],
    );
    expect(family.rows[0].mfa_verified_em).not.toBeNull();

    // Rotate na mesma sessão (sem re-login): access novo já nasce aal2 e a
    // rota de negócio libera — indistinguível do verify TOTP (S-E2).
    const rotated = await request(server())
      .post('/auth/refresh')
      .send({ refreshToken: famAaal1.refreshPlain })
      .expect(200);
    const session = await request(server())
      .get('/auth/session')
      .set('Authorization', `Bearer ${rotated.body.data.accessToken}`)
      .expect(200);
    expect(session.body.data).toMatchObject({ mfa: true, aal: 'aal2' });
    const status = await request(server())
      .get(`${BASE}/status`)
      .set('Authorization', `Bearer ${rotated.body.data.accessToken}`)
      .expect(200);
    expect(status.body.data.remaining).toBe(9);
    expect(status.body.data.low).toBe(false);
    const usedEntry = status.body.data.codes.find((c: { usedAt: string | null }) => c.usedAt !== null);
    expect(usedEntry).toBeDefined();
    expect(typeof usedEntry.usedAt).toBe('string');

    const attempts = await pool.query(
      'SELECT failed_count, locked_until FROM control_plane.operator_recovery_attempts WHERE sub = $1',
      [subA],
    );
    expect(attempts.rows[0].failed_count).toBe(0);
    expect(attempts.rows[0].locked_until).toBeNull();
  });

  it('whenConsumeSameCodeAgain_thenCodeUsedReuseDeniedWithoutIncrement', async () => {
    const before = await pool.query(
      `SELECT count(*)::int AS n FROM control_plane.operator_recovery_audit
       WHERE sub = $1 AND action = 'reuse-denied'`,
      [subA],
    );
    const response = await request(server())
      .post(`${BASE}/consume`)
      .set('Authorization', `Bearer ${aAal1()}`)
      .send({ code: codesA[0] })
      .expect(200);
    expect(response.body.data).toEqual({
      ok: false,
      error: 'mfa-recovery-code-used',
      attemptsRemaining: 5,
    });
    const after = await pool.query(
      `SELECT count(*)::int AS n FROM control_plane.operator_recovery_audit
       WHERE sub = $1 AND action = 'reuse-denied'`,
      [subA],
    );
    expect(after.rows[0].n).toBe(before.rows[0].n + 1);
    const attempts = await pool.query(
      'SELECT failed_count FROM control_plane.operator_recovery_attempts WHERE sub = $1',
      [subA],
    );
    expect(attempts.rows[0].failed_count).toBe(0);
  });

  it('whenRegenerateWithoutOrWrongConfirmation_then409ZeroWrite', async () => {
    const before = await countsFor([subA]);
    const revokedBefore = await pool.query(
      'SELECT revoked_at FROM control_plane.operator_recovery_code_sets WHERE id = $1',
      [setA],
    );
    for (const body of [{}, { confirmation: 'errada' }, { confirmation: 'REVOGAR_CODIGOS_ATUAIS ' }]) {
      const response = await request(server())
        .post(`${BASE}/regenerate`)
        .set('Authorization', `Bearer ${aMfa()}`)
        .send(body)
        .expect(409);
      expect(response.body).toEqual({ version: 'v1', error: 'mfa-recovery-confirmation-required' });
    }
    const after = await countsFor([subA]);
    expect(after).toEqual(before);
    const revokedAfter = await pool.query(
      'SELECT revoked_at FROM control_plane.operator_recovery_code_sets WHERE id = $1',
      [setA],
    );
    expect(revokedAfter.rows[0].revoked_at).toBe(revokedBefore.rows[0].revoked_at);
  });

  it('whenRegenerateValid_thenRevokesOldSetOldCodeDeadNewCodeConsumes', async () => {
    const response = await request(server())
      .post(`${BASE}/regenerate`)
      .set('Authorization', `Bearer ${aMfa()}`)
      .send({ confirmation: CONFIRMATION_TOKEN_FOR_TEST })
      .expect(200);
    expect(operatorRecoveryCodeListEnvelope.safeParse(response.body).success).toBe(true);
    setNew = response.body.data.setId;
    codesNew = response.body.data.codes;
    expect(setNew).not.toBe(setA);

    const oldSet = await pool.query(
      'SELECT revoked_at FROM control_plane.operator_recovery_code_sets WHERE id = $1',
      [setA],
    );
    expect(oldSet.rows[0].revoked_at).not.toBeNull();
    const active = await countsFor([subA]);
    expect(active.activeSets).toBe(1);

    // Código antigo não consumido (set revogado): inválido uniforme, incrementa.
    const oldConsume = await request(server())
      .post(`${BASE}/consume`)
      .set('Authorization', `Bearer ${aAal1()}`)
      .send({ code: codesA[1] })
      .expect(200);
    expect(oldConsume.body.data).toEqual({
      ok: false,
      error: 'mfa-recovery-code-invalid',
      attemptsRemaining: 4,
    });

    const newConsume = await request(server())
      .post(`${BASE}/consume`)
      .set('Authorization', `Bearer ${aAal1()}`)
      .send({ code: codesNew[0] })
      .expect(200);
    expect(newConsume.body.data).toEqual({ ok: true, remaining: 9 });
  });

  it('whenFiveWrongCodes_thenLockedDeniesEvenCorrectAndRegenerateUnlocks', async () => {
    const wrong = 'a'.repeat(24) === codesNew[1] ? 'b'.repeat(24) : 'a'.repeat(24);
    expect(codesNew).not.toContain(wrong);
    for (let i = 0; i < 4; i += 1) {
      const response = await request(server())
        .post(`${BASE}/consume`)
        .set('Authorization', `Bearer ${aAal1()}`)
        .send({ code: wrong })
        .expect(200);
      expect(response.body.data.error).toBe('mfa-recovery-code-invalid');
      expect(response.body.data.attemptsRemaining).toBe(4 - i);
    }
    const fifth = await request(server())
      .post(`${BASE}/consume`)
      .set('Authorization', `Bearer ${aAal1()}`)
      .send({ code: wrong })
      .expect(200);
    expect(fifth.body.data).toEqual({ ok: false, error: 'mfa-recovery-locked', retryAfterSeconds: 900 });

    const attempts = await pool.query(
      'SELECT failed_count, locked_until FROM control_plane.operator_recovery_attempts WHERE sub = $1',
      [subA],
    );
    expect(attempts.rows[0].failed_count).toBe(5);
    expect(new Date(attempts.rows[0].locked_until).getTime()).toBeGreaterThan(Date.now());

    // Lockout antes do hash: código CERTO também é negado durante a trava.
    const correctWhileLocked = await request(server())
      .post(`${BASE}/consume`)
      .set('Authorization', `Bearer ${aAal1()}`)
      .send({ code: codesNew[1] })
      .expect(200);
    expect(correctWhileLocked.body.data.ok).toBe(false);
    expect(correctWhileLocked.body.data.error).toBe('mfa-recovery-locked');
    expect(correctWhileLocked.body.data.retryAfterSeconds).toBeGreaterThan(0);
    expect(correctWhileLocked.body.data.retryAfterSeconds).toBeLessThanOrEqual(900);

    const lockedAudit = await pool.query(
      `SELECT count(*)::int AS n FROM control_plane.operator_recovery_audit
       WHERE sub = $1 AND action = 'locked'`,
      [subA],
    );
    expect(lockedAudit.rows[0].n).toBeGreaterThanOrEqual(2);

    // Regenerate zera attempts e destrava.
    const regen = await request(server())
      .post(`${BASE}/regenerate`)
      .set('Authorization', `Bearer ${aMfa()}`)
      .send({ confirmation: CONFIRMATION_TOKEN_FOR_TEST })
      .expect(200);
    codesNew2 = regen.body.data.codes;
    setNew = regen.body.data.setId;
    const after = await pool.query(
      'SELECT failed_count, locked_until FROM control_plane.operator_recovery_attempts WHERE sub = $1',
      [subA],
    );
    expect(after.rows[0].failed_count).toBe(0);
    expect(after.rows[0].locked_until).toBeNull();
  });

  it('whenOtherOwnerCode_thenInvalidUniformAndOwnerDataUntouched', async () => {
    const genB = await request(server())
      .post(`${BASE}/generate`)
      .set('Authorization', `Bearer ${bMfa()}`)
      .send({})
      .expect(200);
    codesB = genB.body.data.codes;

    const usedBefore = await pool.query(
      `SELECT count(*)::int AS n FROM control_plane.operator_recovery_codes c
       JOIN control_plane.operator_recovery_code_sets s ON s.id = c.set_id
       WHERE s.sub = $1 AND c.used_at IS NOT NULL`,
      [subA],
    );
    const response = await request(server())
      .post(`${BASE}/consume`)
      .set('Authorization', `Bearer ${bAal1()}`)
      .send({ code: codesNew2[0] })
      .expect(200);
    expect(response.body.data).toEqual({
      ok: false,
      error: 'mfa-recovery-code-invalid',
      attemptsRemaining: 4,
    });
    const usedAfter = await pool.query(
      `SELECT count(*)::int AS n FROM control_plane.operator_recovery_codes c
       JOIN control_plane.operator_recovery_code_sets s ON s.id = c.set_id
       WHERE s.sub = $1 AND c.used_at IS NOT NULL`,
      [subA],
    );
    expect(usedAfter.rows[0].n).toBe(usedBefore.rows[0].n);
    // Nenhum vazamento do dono alheio na resposta.
    expect(JSON.stringify(response.body)).not.toContain(subA);
    expect(JSON.stringify(response.body)).not.toContain(codesNew2[0]);
  });

  it('whenAuthzMatrix_thenNamedDenialsWithZeroWrite', async () => {
    const before = await countsFor([subA, subB]);
    const noToken = await request(server()).post(`${BASE}/generate`).send({}).expect(401);
    expect(noToken.body).toEqual({ version: 'v1', error: 'operator-unauthenticated' });

    const cToken = signToken(env, { sub: subC, role: 'operator', mfa: false, jti: randomUUID() });
    for (const call of [
      () => request(server()).post(`${BASE}/generate`).set('Authorization', `Bearer ${cToken}`).send({}),
      () => request(server()).get(`${BASE}/status`).set('Authorization', `Bearer ${cToken}`),
      () =>
        request(server())
          .post(`${BASE}/regenerate`)
          .set('Authorization', `Bearer ${cToken}`)
          .send({ confirmation: CONFIRMATION_TOKEN_FOR_TEST }),
      () => request(server()).post(`${BASE}/consume`).set('Authorization', `Bearer ${cToken}`).send({ code: codesB[0] }),
    ]) {
      const response = await call().expect(403);
      expect(response.body).toEqual({ version: 'v1', error: 'operator-not-admin' });
    }

    for (const call of [
      () => request(server()).post(`${BASE}/generate`).set('Authorization', `Bearer ${aAal1()}`).send({}),
      () => request(server()).get(`${BASE}/status`).set('Authorization', `Bearer ${aAal1()}`),
      () =>
        request(server())
          .post(`${BASE}/regenerate`)
          .set('Authorization', `Bearer ${aAal1()}`)
          .send({ confirmation: CONFIRMATION_TOKEN_FOR_TEST }),
    ]) {
      const response = await call().expect(403);
      expect(response.body).toEqual({ version: 'v1', error: 'operator-mfa-required' });
    }

    const after = await countsFor([subA, subB]);
    expect(after).toEqual(before);
  });

  it('whenOwnerFieldInBody_then400NamingFieldAndZeroWrite', async () => {
    const before = await countsFor([subA]);
    const gen = await request(server())
      .post(`${BASE}/generate`)
      .set('Authorization', `Bearer ${aMfa()}`)
      .send({ sub: subA })
      .expect(400);
    expect(gen.body).toEqual({ version: 'v1', error: 'operator-recovery-invalid-request', field: 'sub' });
    const consume = await request(server())
      .post(`${BASE}/consume`)
      .set('Authorization', `Bearer ${aAal1()}`)
      .send({ code: codesNew2[0], user_id: subA })
      .expect(400);
    expect(consume.body).toEqual({ version: 'v1', error: 'operator-recovery-invalid-request', field: 'user_id' });
    const regen = await request(server())
      .post(`${BASE}/regenerate`)
      .set('Authorization', `Bearer ${aMfa()}`)
      .send({ confirmation: CONFIRMATION_TOKEN_FOR_TEST, sessionId: 'x' })
      .expect(400);
    expect(regen.body.field).toBe('sessionId');
    expect(await countsFor([subA])).toEqual(before);
  });

  it('whenStatusWithoutActiveSet_then409NoActiveSet', async () => {
    const famD = await pool.query(
      `SELECT t.jti FROM control_plane.operator_refresh_tokens t
       JOIN control_plane.operators o ON o.sub = t.sub WHERE o.sub = $1 LIMIT 1`,
      [subD],
    );
    const token = signToken(env, { sub: subD, role: 'super_admin', mfa: true, jti: famD.rows[0].jti });
    const response = await request(server())
      .get(`${BASE}/status`)
      .set('Authorization', `Bearer ${token}`)
      .expect(409);
    expect(response.body).toEqual({ version: 'v1', error: 'mfa-recovery-no-active-set' });
    const consume = await request(server())
      .post(`${BASE}/consume`)
      .set('Authorization', `Bearer ${token}`)
      .send({ code: 'a'.repeat(24) })
      .expect(200);
    expect(consume.body.data).toEqual({ ok: false, error: 'mfa-recovery-no-active-set' });
  });

  it('whenConsumeConcurrentSameCode_thenExactlyOneSuccess', async () => {
    const [one, two] = await Promise.all([
      request(server()).post(`${BASE}/consume`).set('Authorization', `Bearer ${aAal1()}`).send({ code: codesNew2[1] }).expect(200),
      request(server()).post(`${BASE}/consume`).set('Authorization', `Bearer ${aAal1()}`).send({ code: codesNew2[1] }).expect(200),
    ]);
    const successes = [one.body.data, two.body.data].filter((d: { ok: boolean }) => d.ok);
    const failures = [one.body.data, two.body.data].filter((d: { ok: boolean }) => !d.ok);
    expect(successes).toHaveLength(1);
    expect(failures).toHaveLength(1);
    expect(failures[0].error).toBe('mfa-recovery-code-used');
    const used = await pool.query(
      `SELECT count(*)::int AS n FROM control_plane.operator_recovery_codes c
       JOIN control_plane.operator_recovery_code_sets s ON s.id = c.set_id
       WHERE s.sub = $1 AND c.used_at IS NOT NULL AND s.id = $2`,
      [subA, setNew],
    );
    expect(used.rows[0].n).toBe(1);
  });

  it('whenSpikeE2PromotionUnknownJti_then500NamedAndCodeNotBurned', async () => {
    const stranger = signToken(env, { sub: subA, role: 'super_admin', mfa: false, jti: randomUUID() });
    const auditsBefore = await pool.query(
      `SELECT count(*)::int AS n FROM control_plane.operator_recovery_audit
       WHERE sub = $1 AND action = 'consume' AND set_id = $2`,
      [subA, setNew],
    );
    const response = await request(server())
      .post(`${BASE}/consume`)
      .set('Authorization', `Bearer ${stranger}`)
      .send({ code: codesNew2[2] })
      .expect(500);
    expect(response.body).toEqual({ version: 'v1', error: 'mfa-recovery-failed' });
    expect(JSON.stringify(response.body)).not.toContain(codesNew2[2]);

    // Rollback total: código segue utilizável pela sessão verdadeira.
    const stored = await pool.query(
      `SELECT used_at FROM control_plane.operator_recovery_codes c
       JOIN control_plane.operator_recovery_code_sets s ON s.id = c.set_id
       WHERE s.id = $1`,
      [setNew],
    );
    expect(stored.rows.filter((r: { used_at: unknown }) => r.used_at !== null)).toHaveLength(1);
    const retry = await request(server())
      .post(`${BASE}/consume`)
      .set('Authorization', `Bearer ${aAal1()}`)
      .send({ code: codesNew2[2] })
      .expect(200);
    expect(retry.body.data.ok).toBe(true);
    const auditsAfter = await pool.query(
      `SELECT count(*)::int AS n FROM control_plane.operator_recovery_audit
       WHERE sub = $1 AND action = 'consume' AND set_id = $2`,
      [subA, setNew],
    );
    expect(auditsAfter.rows[0].n).toBe(auditsBefore.rows[0].n + 1);
  });

  it('whenSpikeE3RegenerateForcedFailureMidTx_thenTotalRollback', async () => {
    const before = await countsFor([subB]);
    const attemptsBefore = await pool.query(
      'SELECT failed_count, locked_until FROM control_plane.operator_recovery_attempts WHERE sub = $1',
      [subB],
    );
    const proxyPool = {
      connect: async (): Promise<PoolClient> => {
        const real: PoolClient = await pool.connect();
        return {
          query: async (sql: unknown, params?: unknown[]) => {
            const text = String(sql);
            if (text.includes('INSERT INTO control_plane.operator_recovery_codes')) {
              throw new Error('forced-spike-failure');
            }
            return real.query(text, params as never[]);
          },
          release: () => real.release(),
        } as unknown as PoolClient;
      },
    } as unknown as Pool;
    const named = { token: 'CONTROL_PLANE_DB', schema: 'control_plane', role: 'control_plane_app_role', url: CONTROL_PLANE_URL, pool: proxyPool } as never;
    const repo = new PgRecoveryCodeRepository(named);
    await expect(repo.regenerate(subB)).rejects.toThrow('forced-spike-failure');

    expect(await countsFor([subB])).toEqual(before);
    const attemptsAfter = await pool.query(
      'SELECT failed_count, locked_until FROM control_plane.operator_recovery_attempts WHERE sub = $1',
      [subB],
    );
    expect(attemptsAfter.rows[0].failed_count).toBe(attemptsBefore.rows[0]?.failed_count);
    const active = await pool.query(
      `SELECT count(*)::int AS n FROM control_plane.operator_recovery_code_sets
       WHERE sub = $1 AND revoked_at IS NULL`,
      [subB],
    );
    expect(active.rows[0].n).toBe(1);
  });
});
