import { randomBytes, randomUUID } from 'node:crypto';
import { OperatorAuthError } from '../domain/errors';
import { canUnenroll, enrollmentDecision } from '../domain/mfa-policy';
import type {
  AuthTtlConfig,
  Clock,
  MfaRepository,
  RefreshRepository,
  TotpCipher,
} from '../domain/ports';
import {
  DEFAULT_TOTP_PARAMS,
  base32Decode,
  generateTotpSecret,
  otpauthUri,
  verifyTotp,
  type TotpParams,
} from '../domain/totp';
import {
  OPERATOR_ISSUER,
  OPERATOR_TOTP_FRIENDLY_NAME,
  type MfaFactorRecord,
} from '../domain/types';

export interface PublicMfaFactor {
  readonly id: string;
  readonly status: 'verified' | 'unverified';
  readonly friendlyName: string | null;
}

export interface TotpEnrollment {
  readonly factorId: string;
  readonly secret: string;
  readonly uri: string;
}

function factorNotFound(): OperatorAuthError {
  return new OperatorAuthError('operator-mfa-factor-not-found', 401);
}

function paramsOf(factor: MfaFactorRecord): TotpParams {
  return { algorithm: factor.algorithm, digits: factor.digits, period: factor.period };
}

export class ListMfaFactorsUseCase {
  constructor(private readonly mfa: MfaRepository) {}

  async execute(sub: string): Promise<PublicMfaFactor[]> {
    const factors = await this.mfa.listFactors(sub);
    return factors.map((factor) => ({
      id: factor.factorId,
      status: factor.verifiedAt === null ? 'unverified' : 'verified',
      friendlyName: OPERATOR_TOTP_FRIENDLY_NAME,
    }));
  }
}

/** D-03: enroll idempotente; segredo só nesta resposta e cifrado no DB. */
export class EnrollMfaUseCase {
  constructor(
    private readonly mfa: MfaRepository,
    private readonly cipher: TotpCipher,
  ) {}

  async execute(sub: string): Promise<TotpEnrollment> {
    const factors = await this.mfa.listFactors(sub);
    const decision = enrollmentDecision(factors);
    if (decision === 'already-verified') {
      throw new OperatorAuthError('operator-mfa-already-enrolled', 409);
    }
    const params = DEFAULT_TOTP_PARAMS;
    if (decision === 'reuse-unverified') {
      const existing = factors[0];
      let secret: string;
      try {
        secret = this.cipher.decrypt(existing);
      } catch {
        throw new OperatorAuthError('operator-cipher-unavailable', 503);
      }
      return {
        factorId: existing.factorId,
        secret,
        uri: otpauthUri(secret, paramsOf(existing), OPERATOR_ISSUER, 'operator'),
      };
    }

    const secret = generateTotpSecret(randomBytes(20));
    const encrypted = this.cipher.encrypt(secret);
    const factorId = randomUUID();
    await this.mfa.insertFactor({
      sub,
      factorId,
      secretCiphertext: encrypted.secretCiphertext,
      iv: encrypted.iv,
      tag: encrypted.tag,
      keyId: encrypted.keyId,
      algorithm: params.algorithm,
      digits: params.digits,
      period: params.period,
      verifiedAt: null,
      lastUsedStep: null,
    });
    return {
      factorId,
      secret,
      uri: otpauthUri(secret, params, OPERATOR_ISSUER, 'operator'),
    };
  }
}

export class ChallengeMfaUseCase {
  constructor(
    private readonly mfa: MfaRepository,
    private readonly ttl: AuthTtlConfig,
  ) {}

  async execute(sub: string, factorId: string): Promise<{ challengeId: string }> {
    const factors = await this.mfa.listFactors(sub);
    if (factors.length === 0) {
      throw new OperatorAuthError('operator-mfa-not-enrolled', 409);
    }
    const factor = factors.find((item) => item.factorId === factorId);
    if (factor === undefined) throw factorNotFound();
    const challengeId = await this.mfa.createChallenge(
      sub,
      factorId,
      this.ttl.mfaChallengeTtlSeconds,
    );
    return { challengeId };
  }
}

/**
 * Challenge de uso único + janela ±1 + replay guard (`last_used_step`) +
 * prova de MFA na família do refresh dona do access apresentado.
 * Código inválido não consome o challenge; sucesso consome atomicamente.
 */
export class VerifyMfaUseCase {
  constructor(
    private readonly mfa: MfaRepository,
    private readonly cipher: TotpCipher,
    private readonly clock: Clock,
    private readonly refresh: RefreshRepository,
  ) {}

  async execute(input: {
    sub: string;
    factorId: string;
    challengeId: string;
    code: string;
    accessJti?: string;
  }): Promise<{ verified: true; aal: 'aal2' }> {
    const factor = await this.mfa.findFactor(input.sub, input.factorId);
    if (factor === undefined) throw factorNotFound();

    let secret: Buffer;
    try {
      secret = base32Decode(this.cipher.decrypt(factor));
    } catch {
      throw new OperatorAuthError('operator-cipher-unavailable', 503);
    }
    const result = verifyTotp({
      secret,
      code: input.code,
      params: paramsOf(factor),
      atSeconds: Math.floor(this.clock.now().getTime() / 1000),
      lastUsedStep: factor.lastUsedStep,
    });
    if (result.status === 'invalid') {
      throw new OperatorAuthError('operator-mfa-code-invalid', 401);
    }
    if (result.status === 'replay') {
      throw new OperatorAuthError('operator-mfa-replay', 409);
    }

    const consumed = await this.mfa.consumeChallenge(
      input.sub,
      input.factorId,
      input.challengeId,
    );
    if (!consumed) {
      throw new OperatorAuthError('operator-mfa-challenge-invalid', 409);
    }
    const claimed = await this.mfa.claimStep(input.sub, input.factorId, result.step);
    if (!claimed) {
      throw new OperatorAuthError('operator-mfa-replay', 409);
    }
    await this.mfa.markVerified(input.sub, input.factorId);
    if (input.accessJti !== undefined) {
      // A prova vive na família do refresh; sem ela o próximo rotate sai aal1.
      await this.refresh.markMfaVerified(input.sub, input.accessJti);
    }
    return { verified: true, aal: 'aal2' };
  }
}

export class UnenrollMfaUseCase {
  constructor(private readonly mfa: MfaRepository) {}

  async execute(sub: string, factorId: string): Promise<{ updated: true }> {
    const factor = await this.mfa.findFactor(sub, factorId);
    if (factor === undefined) throw factorNotFound();
    if (!canUnenroll(factor)) {
      throw new OperatorAuthError('operator-mfa-factor-verified', 409);
    }
    const deleted = await this.mfa.deleteUnverified(sub, factorId);
    if (!deleted) throw factorNotFound();
    return { updated: true };
  }
}
