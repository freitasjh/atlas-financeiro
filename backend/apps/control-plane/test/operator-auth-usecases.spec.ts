import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { LoginOperatorUseCase } from '../src/operator-auth/application/login-operator.usecase';
import { LogoutOperatorUseCase } from '../src/operator-auth/application/logout-operator.usecase';
import {
  ChallengeMfaUseCase,
  EnrollMfaUseCase,
  ListMfaFactorsUseCase,
  UnenrollMfaUseCase,
  VerifyMfaUseCase,
} from '../src/operator-auth/application/mfa.usecases';
import { ReadOperatorSessionUseCase } from '../src/operator-auth/application/read-operator-session.usecase';
import { RefreshOperatorUseCase } from '../src/operator-auth/application/refresh-operator.usecase';
import { OperatorAuthError } from '../src/operator-auth/domain/errors';
import { base32Decode, hotp, stepAt } from '../src/operator-auth/domain/totp';
import {
  FakePasswordVerifier,
  FakeTotpCipher,
  FixedClock,
  InMemoryMfaRepository,
  InMemoryOperatorRepository,
  InMemoryRefreshRepository,
  TEST_TTL,
  type SeedOperator,
} from './support/operator-fakes';

const SUB_A = '11111111-1111-4111-8111-111111111111';
const SUB_B = '22222222-2222-4222-8222-222222222222';
const NOW = new Date(1_700_000_000 * 1000);

const SEEDS: SeedOperator[] = [
  { sub: SUB_A, email: 'a@atlas.test', role: 'super_admin', passwordHash: '$2a$10$legado' },
  { sub: SUB_B, email: 'b@atlas.test', role: 'super_admin', passwordHash: 'scrypt$ln=17,r=8,p=1$aa$bb' },
];

function identityOf(seeds: SeedOperator[]) {
  return (sub: string) => {
    const found = seeds.find((item) => item.sub === sub);
    return found ? { role: found.role } : undefined;
  };
}

function makeTokens() {
  let count = 0;
  return {
    issue: (input: { sub: string; role: string; mfa: boolean; jti: string }) => {
      count += 1;
      return { accessToken: `access-${input.sub}-${count}-${input.mfa ? 'aal2' : 'aal1'}`, expiresIn: 900 };
    },
  };
}

function setupLogin(options: { valid: boolean; seeds?: SeedOperator[]; passwordHash?: string }) {
  const seeds = (options.seeds ?? SEEDS).map((seed) =>
    options.passwordHash === undefined || seed.sub !== SUB_A
      ? seed
      : { ...seed, passwordHash: options.passwordHash },
  );
  const operators = new InMemoryOperatorRepository(seeds);
  const passwords = new FakePasswordVerifier({ valid: options.valid });
  const refresh = new InMemoryRefreshRepository(identityOf(seeds));
  const usecase = new LoginOperatorUseCase(operators, passwords, refresh, makeTokens(), TEST_TTL);
  return { usecase, refresh, passwords };
}

describe('login do operador: senha legada → scrypt (D-02/RF-03)', () => {
  it('whenLegacyHashValid_thenRehashesToScryptAndPreservesSub', async () => {
    const { usecase, refresh } = setupLogin({ valid: true, passwordHash: '$2a$10$legado' });
    const result = await usecase.execute({ email: 'a@atlas.test', password: 'senha-legada' });
    expect(result.accessToken).toContain(SUB_A);
    // Fator verificado não promove o login: access nasce aal1.
    expect(result.accessToken).toContain('aal1');
    expect(result.refreshToken.length).toBeGreaterThan(0);
    expect(refresh.rehashCalls).toEqual([
      { sub: SUB_A, hash: 'scrypt$ln=17,r=8,p=1$migrado$migrado' },
    ]);
  });

  it('whenScryptHashValid_thenNoRehash', async () => {
    const { usecase, refresh } = setupLogin({ valid: true, passwordHash: 'scrypt$ln=17,r=8,p=1$aa$bb' });
    await usecase.execute({ email: 'a@atlas.test', password: 'senha' });
    expect(refresh.rehashCalls).toEqual([]);
  });

  it('whenPasswordInvalid_thenUniformErrorAndNoSession', async () => {
    const { usecase, refresh } = setupLogin({ valid: false });
    await expect(usecase.execute({ email: 'a@atlas.test', password: 'errada' })).rejects.toMatchObject({
      code: 'operator-invalid-credentials',
      status: 401,
    });
    expect(refresh.tokens.size).toBe(0);
    expect(refresh.rehashCalls).toEqual([]);
  });

  it('whenOperatorInactive_thenSameUniformErrorAndNoSession', async () => {
    const seeds = SEEDS.map((seed) => (seed.sub === SUB_A ? { ...seed, active: false } : seed));
    const { usecase, refresh } = setupLogin({ valid: true, seeds });
    const inactive = await usecase.execute({ email: 'a@atlas.test', password: 'senha' }).catch((error) => error);
    const wrong = await setupLogin({ valid: false }).usecase
      .execute({ email: 'a@atlas.test', password: 'senha' })
      .catch((error) => error);
    expect(inactive).toBeInstanceOf(OperatorAuthError);
    expect(wrong).toBeInstanceOf(OperatorAuthError);
    expect((inactive as OperatorAuthError).code).toBe((wrong as OperatorAuthError).code);
    expect((inactive as OperatorAuthError).message).toBe((wrong as OperatorAuthError).message);
    expect(refresh.tokens.size).toBe(0);
  });

  it('whenEmailUnknown_thenDummyDerivationRunsAndSameError', async () => {
    const { usecase, passwords } = setupLogin({ valid: false });
    await expect(usecase.execute({ email: 'nao-existe@atlas.test', password: 'x' })).rejects.toMatchObject({
      code: 'operator-invalid-credentials',
    });
    expect(passwords.dummyCalls).toBe(1);
  });

  it('whenTwoOperatorsLogin_thenEachFamilyBelongsToItsOwner', async () => {
    const { usecase, refresh } = setupLogin({ valid: true });
    await usecase.execute({ email: 'a@atlas.test', password: 'senha' });
    await usecase.execute({ email: 'b@atlas.test', password: 'senha' });
    expect(refresh.activeTokensOf(SUB_A)).toBe(1);
    expect(refresh.activeTokensOf(SUB_B)).toBe(1);
    for (const token of refresh.tokens.values()) {
      if (token.sub === SUB_A) expect(token.familyId).not.toBe(
        [...refresh.tokens.values()].find((item) => item.sub === SUB_B)?.familyId,
      );
    }
  });
});

describe('refresh do operador: rotação e revogação (D-04/RF-04)', () => {
  async function issued() {
    const refresh = new InMemoryRefreshRepository(identityOf(SEEDS));
    const first = await refresh.issue(SUB_A, 3600);
    const usecase = new RefreshOperatorUseCase(refresh, makeTokens(), TEST_TTL);
    return { refresh, first, usecase };
  }

  it('whenRotated_thenOldBecomesUsedAndNewIsActive', async () => {
    const { refresh, first, usecase } = await issued();
    const rotated = await usecase.execute(first.refreshToken);
    expect(rotated.refreshToken).not.toBe(first.refreshToken);
    const states = [...refresh.tokens.values()].filter((token) => token.familyId === first.familyId).map((token) => token.estado);
    expect(states.sort()).toEqual(['ativo', 'usado']);
  });

  it('whenUsedRefreshReplayed_thenFamilyRevokedAnd401', async () => {
    const { refresh, first, usecase } = await issued();
    await usecase.execute(first.refreshToken);
    await expect(usecase.execute(first.refreshToken)).rejects.toMatchObject({
      code: 'operator-refresh-reuse',
      status: 401,
    });
    expect([...refresh.tokens.values()].every((token) => token.estado === 'revogado')).toBe(true);
    expect([...refresh.families.values()].every((family) => family.estado === 'revogado')).toBe(true);
  });

  it('whenRefreshExpired_then401Expired', async () => {
    const { refresh, first, usecase } = await issued();
    const token = [...refresh.tokens.values()][0];
    token.expiraEm = new Date(NOW.getTime() - 1000);
    await expect(usecase.execute(first.refreshToken)).rejects.toMatchObject({
      code: 'operator-refresh-expired',
    });
  });

  it('whenLogout_thenFamilyAndJtiRevokedForOwnerOnly', async () => {
    const refresh = new InMemoryRefreshRepository(identityOf(SEEDS));
    const a = await refresh.issue(SUB_A, 3600);
    const b = await refresh.issue(SUB_B, 3600);
    const usecase = new LogoutOperatorUseCase(refresh, {
      revoke: (sub, jti, motivo) => refresh.revokeJti(sub, jti, motivo),
    });
    await usecase.execute({ sub: SUB_A, jti: a.jti, refreshToken: a.refreshToken });
    expect(refresh.revocations.get(a.jti)).toBe(SUB_A);
    expect([...refresh.tokens.values()].filter((token) => token.familyId === a.familyId).every((token) => token.estado === 'revogado')).toBe(true);
    expect([...refresh.tokens.values()].filter((token) => token.familyId === b.familyId).every((token) => token.estado === 'ativo')).toBe(true);
    // outro dono não revoga a família alheia
    expect(await refresh.revokeFamilyByToken(b.refreshToken, SUB_A)).toBe(false);
  });
});

describe('sessão do operador: MFA é da sessão, não do fator (RF-04/RF-07)', () => {
  it('whenFamilyHasNoProof_thenAal1EvenWithVerifiedFactor', async () => {
    const operators = new InMemoryOperatorRepository(SEEDS);
    const refresh = new InMemoryRefreshRepository(identityOf(SEEDS));
    const usecase = new ReadOperatorSessionUseCase(operators, refresh);
    const session = await refresh.issue(SUB_A, 3600);
    expect(await usecase.execute(SUB_A, session.jti)).toEqual({
      id: SUB_A,
      role: 'super_admin',
      mfa: false,
      aal: 'aal1',
    });
    await refresh.markMfaVerified(SUB_A, session.jti);
    expect(await usecase.execute(SUB_A, session.jti)).toEqual({
      id: SUB_A,
      role: 'super_admin',
      mfa: true,
      aal: 'aal2',
    });
  });

  it('whenOperatorInactive_thenSessionDenied', async () => {
    const operators = new InMemoryOperatorRepository(
      SEEDS.map((seed) => (seed.sub === SUB_A ? { ...seed, active: false } : seed)),
    );
    const refresh = new InMemoryRefreshRepository(identityOf(SEEDS));
    const usecase = new ReadOperatorSessionUseCase(operators, refresh);
    await expect(usecase.execute(SUB_A, undefined)).rejects.toMatchObject({
      code: 'operator-session-denied',
      status: 401,
    });
  });
});

describe('MFA do operador: enroll/challenge/verify (D-03/RF-05)', () => {
  function setup() {
    const mfa = new InMemoryMfaRepository();
    const cipher = new FakeTotpCipher();
    const clock = new FixedClock(NOW);
    const refresh = new InMemoryRefreshRepository(identityOf(SEEDS));
    return {
      mfa,
      cipher,
      clock,
      refresh,
      enroll: new EnrollMfaUseCase(mfa, cipher),
      challenge: new ChallengeMfaUseCase(mfa, TEST_TTL),
      verify: new VerifyMfaUseCase(mfa, cipher, clock, refresh),
      list: new ListMfaFactorsUseCase(mfa),
      unenroll: new UnenrollMfaUseCase(mfa),
    };
  }

  it('whenEnrolled_thenSecretReturnedOnceAndFactorUnverified', async () => {
    const { enroll, mfa, list } = setup();
    const result = await enroll.execute(SUB_A);
    expect(result.secret).toMatch(/^[A-Z2-7]+$/);
    expect(result.uri).toContain(result.secret);
    expect(mfa.factors[0].verifiedAt).toBeNull();
    expect(mfa.factors[0].keyId).toBe('k1');
    expect(await list.execute(SUB_A)).toEqual([
      { id: result.factorId, status: 'unverified', friendlyName: 'Atlas Internal' },
    ]);
  });

  it('whenEnrolledTwice_thenSameUnverifiedFactorReused', async () => {
    const { enroll, mfa } = setup();
    const first = await enroll.execute(SUB_A);
    const second = await enroll.execute(SUB_A);
    expect(second.factorId).toBe(first.factorId);
    expect(second.secret).toBe(first.secret);
    expect(mfa.factors).toHaveLength(1);
  });

  it('whenVerifiedFactorExists_thenEnrollConflicts', async () => {
    const { enroll, mfa } = setup();
    await enroll.execute(SUB_A);
    await mfa.markVerified(SUB_A, mfa.factors[0].factorId);
    await expect(enroll.execute(SUB_A)).rejects.toMatchObject({
      code: 'operator-mfa-already-enrolled',
      status: 409,
    });
  });

  it('whenChallengeWithoutAnyFactor_then409', async () => {
    const { challenge } = setup();
    await expect(challenge.execute(SUB_A, randomUUID())).rejects.toMatchObject({
      code: 'operator-mfa-not-enrolled',
      status: 409,
    });
  });

  it('whenEnrollChallengeVerifyWithValidCode_thenVerifiedAndAal2OnlyForThatSession', async () => {
    const { enroll, challenge, verify, mfa, cipher, clock, refresh } = setup();
    const session = await refresh.issue(SUB_A, 3600);
    const factor = await enroll.execute(SUB_A);
    const { challengeId } = await challenge.execute(SUB_A, factor.factorId);
    const secret = base32Decode(cipher.decrypt(mfa.factors[0]));
    const code = hotp(secret, stepAt(Math.floor(clock.now().getTime() / 1000), 30), {
      algorithm: 'SHA1',
      digits: 6,
      period: 30,
    });
    expect(await refresh.isMfaVerified(SUB_A, session.jti)).toBe(false);
    await expect(
      verify.execute({
        sub: SUB_A,
        factorId: factor.factorId,
        challengeId,
        code,
        accessJti: session.jti,
      }),
    ).resolves.toEqual({ verified: true, aal: 'aal2' });
    expect(mfa.factors[0].lastUsedStep).not.toBeNull();
    // A prova é da sessão: só ela passa a emitir aal2.
    expect(await refresh.isMfaVerified(SUB_A, session.jti)).toBe(true);
  });

  it('whenSameCodeReplayed_then409', async () => {
    const { enroll, challenge, verify, mfa, cipher, clock } = setup();
    const factor = await enroll.execute(SUB_A);
    await mfa.markVerified(SUB_A, factor.factorId);
    const secret = base32Decode(cipher.decrypt(mfa.factors[0]));
    const code = hotp(secret, stepAt(Math.floor(clock.now().getTime() / 1000), 30), {
      algorithm: 'SHA1',
      digits: 6,
      period: 30,
    });
    const first = await challenge.execute(SUB_A, factor.factorId);
    await verify.execute({ sub: SUB_A, factorId: factor.factorId, challengeId: first.challengeId, code });
    const second = await challenge.execute(SUB_A, factor.factorId);
    await expect(
      verify.execute({ sub: SUB_A, factorId: factor.factorId, challengeId: second.challengeId, code }),
    ).rejects.toMatchObject({ code: 'operator-mfa-replay', status: 409 });
  });

  it('whenSessionOfAnotherOperator_thenMfaProofIsNotShared', async () => {
    const { enroll, challenge, verify, mfa, cipher, clock, refresh } = setup();
    const sessionA = await refresh.issue(SUB_A, 3600);
    const sessionB = await refresh.issue(SUB_B, 3600);
    const factor = await enroll.execute(SUB_A);
    const { challengeId } = await challenge.execute(SUB_A, factor.factorId);
    const secret = base32Decode(cipher.decrypt(mfa.factors[0]));
    const code = hotp(secret, stepAt(Math.floor(clock.now().getTime() / 1000), 30), {
      algorithm: 'SHA1',
      digits: 6,
      period: 30,
    });
    await verify.execute({
      sub: SUB_A,
      factorId: factor.factorId,
      challengeId,
      code,
      accessJti: sessionA.jti,
    });
    expect(await refresh.isMfaVerified(SUB_A, sessionA.jti)).toBe(true);
    expect(await refresh.isMfaVerified(SUB_B, sessionB.jti)).toBe(false);
  });

  it('whenCodeInvalid_then401AndChallengeNotConsumed', async () => {
    const { enroll, challenge, verify, mfa } = setup();
    const factor = await enroll.execute(SUB_A);
    await mfa.markVerified(SUB_A, factor.factorId);
    const { challengeId } = await challenge.execute(SUB_A, factor.factorId);
    await expect(
      verify.execute({ sub: SUB_A, factorId: factor.factorId, challengeId, code: '000000' }),
    ).rejects.toMatchObject({ code: 'operator-mfa-code-invalid', status: 401 });
    expect(mfa.challenges.get(challengeId)?.consumed).toBe(false);
  });

  it('whenFactorOfAnotherOperator_thenNotFound', async () => {
    const { enroll, challenge } = setup();
    const factor = await enroll.execute(SUB_A);
    // Sem nenhum fator, o 409 de "não inscrito" vem antes de qualquer id.
    await expect(challenge.execute(SUB_B, factor.factorId)).rejects.toMatchObject({
      code: 'operator-mfa-not-enrolled',
      status: 409,
    });
    await enroll.execute(SUB_B);
    await expect(challenge.execute(SUB_B, factor.factorId)).rejects.toMatchObject({
      code: 'operator-mfa-factor-not-found',
      status: 401,
    });
  });

  it('whenUnenrollVerified_then409AndUnverifiedDeleted', async () => {
    const { enroll, unenroll, mfa } = setup();
    const factor = await enroll.execute(SUB_A);
    await expect(unenroll.execute(SUB_A, factor.factorId)).resolves.toEqual({ updated: true });
    expect(mfa.factors).toHaveLength(0);
    const again = await enroll.execute(SUB_A);
    await mfa.markVerified(SUB_A, again.factorId);
    await expect(unenroll.execute(SUB_A, again.factorId)).rejects.toMatchObject({
      code: 'operator-mfa-factor-verified',
      status: 409,
    });
  });
});

describe('erros sem PII (NFR-01)', () => {
  it('whenErrorsSerialized_thenNoTokenSecretEmailOrSub', () => {
    const codes = [
      'operator-invalid-credentials',
      'operator-refresh-reuse',
      'operator-mfa-replay',
      'operator-mfa-code-invalid',
    ];
    for (const code of codes) {
      const error = new OperatorAuthError(code as never, 401);
      const serialized = JSON.stringify({ message: error.message, ...error.toEnvelope() });
      expect(serialized).not.toMatch(/@|token|secret|password|sub/i);
      expect(serialized).toContain(code);
    }
  });
});
