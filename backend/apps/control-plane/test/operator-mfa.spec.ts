import { randomBytes, randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AesGcmTotpCipher } from '../src/operator-auth/adapters/mfa-secret.cipher';
import { PgMfaRepository } from '../src/operator-auth/adapters/mfa.repository';
import {
  ChallengeMfaUseCase,
  EnrollMfaUseCase,
  ListMfaFactorsUseCase,
  UnenrollMfaUseCase,
  VerifyMfaUseCase,
} from '../src/operator-auth/application/mfa.usecases';
import { base32Decode, hotp, stepAt } from '../src/operator-auth/domain/totp';
import { loadControlPlaneDatabaseUrl } from './support/env';
import { applyControlPlaneMigration } from './support/migrate';
import { FixedClock } from './support/operator-fakes';

const KEY_1 = randomBytes(32).toString('base64');
const KEY_2 = randomBytes(32).toString('base64');

function cipherWith(activeKid = 'k1'): AesGcmTotpCipher {
  return new AesGcmTotpCipher(
    new ConfigService({
      CONTROL_PLANE_MFA_KEYS: JSON.stringify({ k1: KEY_1, k2: KEY_2 }),
      CONTROL_PLANE_MFA_ACTIVE_KEY_ID: activeKid,
    }),
  );
}

describe('cifra AES-256-GCM do segredo TOTP (D-03)', () => {
  it('whenEncrypted_thenRoundtripWithKeyIdAndUniqueNonce', () => {
    const cipher = cipherWith();
    const first = cipher.encrypt('JBSWY3DPEHPK3PXP');
    const second = cipher.encrypt('JBSWY3DPEHPK3PXP');
    expect(first.keyId).toBe('k1');
    expect(first.secretCiphertext.toString()).not.toContain('JBSWY3DPEHPK3PXP');
    expect(first.iv.equals(second.iv)).toBe(false);
    expect(
      cipher.decrypt({
        secretCiphertext: first.secretCiphertext,
        iv: first.iv,
        tag: first.tag,
        keyId: first.keyId,
      }),
    ).toBe('JBSWY3DPEHPK3PXP');
  });

  it('whenKeyUnknown_thenFailsClosed', () => {
    const cipher = cipherWith();
    const encrypted = cipher.encrypt('segredo');
    expect(() =>
      cipher.decrypt({ ...encrypted, keyId: 'k-desconhecida' }),
    ).toThrow();
  });

  it('whenTagTampered_thenFailsClosed', () => {
    const cipher = cipherWith();
    const encrypted = cipher.encrypt('segredo');
    const tamperedTag = Buffer.from(encrypted.tag);
    tamperedTag[0] ^= 0xff;
    expect(() => cipher.decrypt({ ...encrypted, tag: tamperedTag })).toThrow();
  });

  it('whenEnvMissing_thenFailsClosed', () => {
    const cipher = new AesGcmTotpCipher(new ConfigService({}));
    expect(() => cipher.encrypt('segredo')).toThrow(/MFA/);
  });
});

const CONTROL_PLANE_URL = loadControlPlaneDatabaseUrl();

describe.skipIf(!CONTROL_PLANE_URL)('MFA do operador em DB real (RF-05)', () => {
  let pool: Pool;
  let clock: FixedClock;
  let enroll: EnrollMfaUseCase;
  let challenge: ChallengeMfaUseCase;
  let verify: VerifyMfaUseCase;
  let unenroll: UnenrollMfaUseCase;
  let list: ListMfaFactorsUseCase;
  let mfa: PgMfaRepository;
  const prefix = `mfa-${randomUUID().slice(0, 8)}`;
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
    const named = {
      token: 'CONTROL_PLANE_DB',
      schema: 'control_plane',
      role: 'control_plane_app_role',
      url: CONTROL_PLANE_URL as string,
      pool,
    } as never;
    mfa = new PgMfaRepository(named);
    const cipher = cipherWith();
    clock = new FixedClock(new Date(1_700_000_000 * 1000));
    const ttl = { refreshTtlSeconds: 3600, mfaChallengeTtlSeconds: 300 };
    enroll = new EnrollMfaUseCase(mfa, cipher);
    challenge = new ChallengeMfaUseCase(mfa, ttl);
    // Sem access jti neste IT de domínio: a prova de sessão tem spec próprio.
    verify = new VerifyMfaUseCase(mfa, cipher, clock, {
      markMfaVerified: async () => true,
    } as never);
    unenroll = new UnenrollMfaUseCase(mfa);
    list = new ListMfaFactorsUseCase(mfa);
  });

  afterAll(async () => {
    if (!pool) return;
    await pool.query('DELETE FROM control_plane.operator_mfa_challenges WHERE sub = ANY($1)', [[A, B]]);
    await pool.query('DELETE FROM control_plane.operator_mfa_secrets WHERE sub = ANY($1)', [[A, B]]);
    await pool.query('DELETE FROM control_plane.operators WHERE sub = ANY($1)', [[A, B]]);
    await pool.end();
  });

  function validCode(secret: string, at: Date): string {
    return hotp(base32Decode(secret), stepAt(Math.floor(at.getTime() / 1000), 30), {
      algorithm: 'SHA1',
      digits: 6,
      period: 30,
    });
  }

  it('whenEnrolled_thenSecretCiphertextOnlyInDbWithKeyId', async () => {
    const enrollment = await enroll.execute(A);
    expect(await list.execute(A)).toEqual([
      { id: enrollment.factorId, status: 'unverified', friendlyName: 'Atlas Internal' },
    ]);
    const row = await pool.query(
      'SELECT secret_ciphertext, key_id, algorithm, digits, period FROM control_plane.operator_mfa_secrets WHERE sub = $1',
      [A],
    );
    expect(row.rows[0].key_id).toBe('k1');
    expect(row.rows[0].algorithm).toBe('SHA1');
    expect(row.rows[0].digits).toBe(6);
    expect(row.rows[0].period).toBe(30);
    expect(row.rows[0].secret_ciphertext.toString('utf8')).not.toContain(enrollment.secret);
  });

  it('whenTwoOperators_thenFactorsAreIsolatedByRls', async () => {
    const aFactor = (await list.execute(A))[0];
    await expect(challenge.execute(B, aFactor.id)).rejects.toMatchObject({
      code: 'operator-mfa-not-enrolled',
    });
    await enroll.execute(B);
    await expect(challenge.execute(B, aFactor.id)).rejects.toMatchObject({
      code: 'operator-mfa-factor-not-found',
    });
    await expect(unenroll.execute(B, aFactor.id)).rejects.toMatchObject({
      code: 'operator-mfa-factor-not-found',
    });
  });

  it('whenChallengeAndVerify_thenVerifiedAndReplayRefused', async () => {
    const factor = (await list.execute(A))[0];
    const { challengeId } = await challenge.execute(A, factor.id);
    const secret = (await pool.query(
      'SELECT secret_ciphertext FROM control_plane.operator_mfa_secrets WHERE sub = $1',
      [A],
    )).rows[0];
    expect(secret).toBeDefined();
    // O segredo em claro só existe na resposta do enroll; o teste o obtém de novo
    // pelo caminho idempotente do enroll (mesmo fator não verificado).
    const enrollment = await enroll.execute(A);
    const code = validCode(enrollment.secret, clock.now());
    await expect(
      verify.execute({ sub: A, factorId: factor.id, challengeId, code }),
    ).resolves.toEqual({ verified: true, aal: 'aal2' });

    const second = await challenge.execute(A, factor.id);
    await expect(
      verify.execute({ sub: A, factorId: factor.id, challengeId: second.challengeId, code }),
    ).rejects.toMatchObject({ code: 'operator-mfa-replay', status: 409 });
  });

  it('whenVerified_thenUnenrollRefusedAndSecondEnrollConflicts', async () => {
    const factor = (await list.execute(A))[0];
    expect(factor.status).toBe('verified');
    await expect(unenroll.execute(A, factor.id)).rejects.toMatchObject({
      code: 'operator-mfa-factor-verified',
      status: 409,
    });
    await expect(enroll.execute(A)).rejects.toMatchObject({
      code: 'operator-mfa-already-enrolled',
      status: 409,
    });
  });
});
