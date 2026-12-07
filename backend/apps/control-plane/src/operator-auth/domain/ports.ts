import type { RefreshFailureReason } from '@security/refresh-token';
import type {
  IssuedRefresh,
  MfaFactorRecord,
  OperatorCredential,
  OperatorIdentity,
} from './types';

export type RotateRefreshOutcome =
  | { readonly kind: 'issued'; readonly issued: IssuedRefresh }
  | { readonly kind: 'failed'; readonly reason: RefreshFailureReason };

export interface OperatorRepository {
  findSubByEmail(email: string): Promise<string | undefined>;
  findCredentialBySub(sub: string): Promise<OperatorCredential | undefined>;
  findIdentityBySub(sub: string): Promise<OperatorIdentity | undefined>;
}

export interface RefreshRepository {
  /** Primeiro par da família; opcionalmente regrava o hash de senha na MESMA transação. */
  issue(
    sub: string,
    ttlSeconds: number,
    options?: { rehashPasswordTo?: string },
  ): Promise<IssuedRefresh>;
  rotate(opaqueTokenHash: string, ttlSeconds: number): Promise<RotateRefreshOutcome>;
  revokeFamilyByToken(opaqueTokenHash: string, sub: string): Promise<boolean>;
  revokeJti(sub: string, jti: string, motivo: string): Promise<void>;
  /** Grava a prova de MFA da sessão na família dona do access `jti`. */
  markMfaVerified(sub: string, accessJti: string): Promise<boolean>;
  /** Prova de MFA da família dona do access `jti` (nunca `EXISTS(verified_at)`). */
  isMfaVerified(sub: string, accessJti: string | undefined): Promise<boolean>;
}

export interface MfaRepository {
  listFactors(sub: string): Promise<MfaFactorRecord[]>;
  findFactor(sub: string, factorId: string): Promise<MfaFactorRecord | undefined>;
  insertFactor(record: MfaFactorRecord): Promise<void>;
  /** false = passo já usado (replay) ou fator alheio. */
  claimStep(sub: string, factorId: string, step: number): Promise<boolean>;
  markVerified(sub: string, factorId: string): Promise<void>;
  deleteUnverified(sub: string, factorId: string): Promise<boolean>;
  createChallenge(sub: string, factorId: string, ttlSeconds: number): Promise<string>;
  /** Consome atomicamente; false = challenge inexistente, expirado ou já consumido. */
  consumeChallenge(sub: string, factorId: string, challengeId: string): Promise<boolean>;
}

export interface PasswordVerifier {
  classify(stored: string): 'scrypt' | 'bcrypt' | 'unknown';
  verify(password: string, stored: string): Promise<boolean>;
  needsRehash(stored: string): boolean;
  /** Hash de migração (mesmo formato/parâmetros; sem política de tamanho). */
  hashForMigration(password: string): Promise<string>;
  /** Verificação com hash descartável para tempo uniforme. */
  verifyDummy(password: string): Promise<void>;
}

export interface EncryptedSecret {
  readonly secretCiphertext: Buffer;
  readonly iv: Buffer;
  readonly tag: Buffer;
  readonly keyId: string;
}

export interface TotpCipher {
  encrypt(secret: string): EncryptedSecret;
  decrypt(record: Pick<MfaFactorRecord, 'secretCiphertext' | 'iv' | 'tag' | 'keyId'>): string;
}

export interface AccessTokenIssuer {
  issue(input: { sub: string; role: string; mfa: boolean; jti: string }): {
    accessToken: string;
    expiresIn: number;
  };
}

export interface Clock {
  now(): Date;
}

export interface LoginThrottlePort {
  withTicket<T>(ip: string, work: () => Promise<T>): Promise<T>;
}

export interface AuthTtlConfig {
  readonly refreshTtlSeconds: number;
  readonly mfaChallengeTtlSeconds: number;
}
