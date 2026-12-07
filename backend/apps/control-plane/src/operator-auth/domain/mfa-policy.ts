import type { MfaFactorRecord } from './types';

export type EnrollmentDecision = 'create' | 'reuse-unverified' | 'already-verified';

/** 1 fator verificado por operador (índice único parcial no DDL). */
export function enrollmentDecision(factors: readonly MfaFactorRecord[]): EnrollmentDecision {
  if (factors.some((factor) => factor.verifiedAt !== null)) return 'already-verified';
  if (factors.length > 0) return 'reuse-unverified';
  return 'create';
}

/** Unenroll só de fator NÃO verificado. */
export function canUnenroll(factor: MfaFactorRecord): boolean {
  return factor.verifiedAt === null;
}

export function hasVerifiedFactor(factors: readonly MfaFactorRecord[]): boolean {
  return factors.some((factor) => factor.verifiedAt !== null);
}
