import type { Aal } from '@security/session-claims';

export const OPERATOR_TOTP_FRIENDLY_NAME = 'Atlas Internal' as const;
export const OPERATOR_ISSUER = 'Atlas Internal' as const;

export interface OperatorIdentity {
  readonly sub: string;
  readonly role: string;
  readonly active: boolean;
}

export interface OperatorCredential extends OperatorIdentity {
  readonly passwordHash: string;
}

export interface RefreshTokenRecord {
  readonly tokenHash: string;
  readonly familyId: string;
  readonly sub: string;
  readonly jti: string;
  readonly estado: 'ativo' | 'usado' | 'revogado';
  readonly expiraEm: Date;
}

export interface IssuedRefresh {
  readonly refreshToken: string;
  readonly tokenHash: string;
  readonly familyId: string;
  readonly jti: string;
  readonly sub: string;
  readonly role: string;
  readonly mfa: boolean;
}

export interface MfaFactorRecord {
  readonly sub: string;
  readonly factorId: string;
  readonly secretCiphertext: Buffer;
  readonly iv: Buffer;
  readonly tag: Buffer;
  readonly keyId: string;
  readonly algorithm: 'SHA1' | 'SHA256' | 'SHA512';
  readonly digits: number;
  readonly period: number;
  readonly verifiedAt: Date | null;
  readonly lastUsedStep: number | null;
}

export interface OperatorSessionSnapshot {
  readonly id: string;
  readonly role: string;
  readonly mfa: boolean;
  readonly aal: Aal;
}
