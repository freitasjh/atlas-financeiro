import { describe, expect, it } from 'vitest';
import { credentialTransition } from '../src/operator-auth/domain/credential-policy';
import {
  canUnenroll,
  enrollmentDecision,
  hasVerifiedFactor,
} from '../src/operator-auth/domain/mfa-policy';
import {
  deriveAal,
  requiresMfa,
  toSessionSnapshot,
} from '../src/operator-auth/domain/session-policy';
import {
  base32Decode,
  base32Encode,
  DEFAULT_TOTP_PARAMS,
  hotp,
  otpauthUri,
  stepAt,
  verifyTotp,
} from '../src/operator-auth/domain/totp';
import type { MfaFactorRecord } from '../src/operator-auth/domain/types';

const RFC_SECRET = Buffer.from('12345678901234567890');

function factor(overrides: Partial<MfaFactorRecord> = {}): MfaFactorRecord {
  return {
    sub: 'u-1',
    factorId: 'f-1',
    secretCiphertext: Buffer.from('x'),
    iv: Buffer.from('i'),
    tag: Buffer.from('t'),
    keyId: 'k1',
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    verifiedAt: null,
    lastUsedStep: null,
    ...overrides,
  };
}

describe('domínio: TOTP RFC 6238 (RF-05)', () => {
  const params8 = { algorithm: 'SHA1' as const, digits: 8, period: 30 };

  it.each([
    [59, '94287082'],
    [1111111109, '07081804'],
    [1111111111, '14050471'],
    [1234567890, '89005924'],
    [2000000000, '69279037'],
    [20000000000, '65353130'],
  ])('whenRfcVectorAt%s_thenCodeMatches', (at, expected) => {
    expect(hotp(RFC_SECRET, stepAt(at, 30), params8)).toBe(expected);
  });

  it('whenBase32Roundtrip_thenSecretPreserved', () => {
    const encoded = base32Encode(RFC_SECRET);
    expect(base32Decode(encoded).equals(RFC_SECRET)).toBe(true);
    expect(encoded).toMatch(/^[A-Z2-7]+$/);
  });

  it('whenCodeFromPreviousStep_thenAcceptedWithinWindow', () => {
    const at = 1_700_000_000;
    const step = stepAt(at, DEFAULT_TOTP_PARAMS.period);
    const code = hotp(RFC_SECRET, step - 1, DEFAULT_TOTP_PARAMS);
    expect(verifyTotp({ secret: RFC_SECRET, code, params: DEFAULT_TOTP_PARAMS, atSeconds: at, lastUsedStep: null })).toEqual({
      status: 'valid',
      step: step - 1,
    });
  });

  it('whenCodeFromNextStep_thenAcceptedWithinWindow', () => {
    const at = 1_700_000_000;
    const step = stepAt(at, DEFAULT_TOTP_PARAMS.period);
    const code = hotp(RFC_SECRET, step + 1, DEFAULT_TOTP_PARAMS);
    expect(verifyTotp({ secret: RFC_SECRET, code, params: DEFAULT_TOTP_PARAMS, atSeconds: at, lastUsedStep: null }).status).toBe('valid');
  });

  it('whenCodeOutsidePlusMinusOne_thenRejected', () => {
    const at = 1_700_000_000;
    const step = stepAt(at, DEFAULT_TOTP_PARAMS.period);
    const code = hotp(RFC_SECRET, step + 2, DEFAULT_TOTP_PARAMS);
    expect(verifyTotp({ secret: RFC_SECRET, code, params: DEFAULT_TOTP_PARAMS, atSeconds: at, lastUsedStep: null }).status).toBe('invalid');
  });

  it('whenSameStepReused_thenReplay', () => {
    const at = 1_700_000_000;
    const step = stepAt(at, DEFAULT_TOTP_PARAMS.period);
    const code = hotp(RFC_SECRET, step, DEFAULT_TOTP_PARAMS);
    expect(verifyTotp({ secret: RFC_SECRET, code, params: DEFAULT_TOTP_PARAMS, atSeconds: at, lastUsedStep: step }).status).toBe('replay');
    expect(verifyTotp({ secret: RFC_SECRET, code, params: DEFAULT_TOTP_PARAMS, atSeconds: at, lastUsedStep: step - 1 }).status).toBe('valid');
  });

  it('whenCodeMalformed_thenInvalid', () => {
    expect(verifyTotp({ secret: RFC_SECRET, code: 'abc', params: DEFAULT_TOTP_PARAMS, atSeconds: 0, lastUsedStep: null }).status).toBe('invalid');
    expect(verifyTotp({ secret: RFC_SECRET, code: '12345', params: DEFAULT_TOTP_PARAMS, atSeconds: 0, lastUsedStep: null }).status).toBe('invalid');
  });

  it('whenUriBuilt_thenNoPiiAndParamsPersisted', () => {
    const uri = otpauthUri('JBSWY3DPEHPK3PXP', DEFAULT_TOTP_PARAMS, 'Atlas Internal', 'operator');
    expect(uri.startsWith('otpauth://totp/')).toBe(true);
    expect(uri).toContain('secret=JBSWY3DPEHPK3PXP');
    expect(uri).toContain('digits=6');
    expect(uri).toContain('period=30');
    expect(uri).toContain('algorithm=SHA1');
    expect(uri).not.toContain('@');
  });
});

describe('domínio: política de sessão (RF-07/Q-01)', () => {
  it('whenMfaDerived_thenAal2OnlyWithMfa', () => {
    expect(deriveAal(true)).toBe('aal2');
    expect(deriveAal(false)).toBe('aal1');
  });

  it('whenOperatorIsSuperAdmin_thenMfaRequired', () => {
    expect(requiresMfa('super_admin')).toBe(true);
    expect(requiresMfa('viewer')).toBe(false);
  });

  it('whenSnapshotBuilt_thenOnlyIdRoleMfaAal', () => {
    const identity = { sub: 'sub-1', role: 'super_admin', active: true };
    const snapshot = toSessionSnapshot(identity, true);
    expect(snapshot).toEqual({ id: 'sub-1', role: 'super_admin', mfa: true, aal: 'aal2' });
    expect(toSessionSnapshot(identity, false)).toEqual({
      id: 'sub-1',
      role: 'super_admin',
      mfa: false,
      aal: 'aal1',
    });
    expect(Object.keys(snapshot).sort()).toEqual(['aal', 'id', 'mfa', 'role']);
    expect(JSON.stringify(snapshot)).not.toMatch(/@|email|name/);
  });
});

describe('domínio: transição de credencial (D-02)', () => {
  it('whenLegacyValid_thenRehash', () => {
    expect(credentialTransition({ kind: 'bcrypt', valid: true, needsRehash: false })).toBe('accept-and-rehash');
  });

  it('whenScryptValidCurrent_thenAccept', () => {
    expect(credentialTransition({ kind: 'scrypt', valid: true, needsRehash: false })).toBe('accept');
  });

  it('whenScryptOldParams_thenRehash', () => {
    expect(credentialTransition({ kind: 'scrypt', valid: true, needsRehash: true })).toBe('accept-and-rehash');
  });

  it('whenInvalid_thenRejectRegardlessOfKind', () => {
    expect(credentialTransition({ kind: 'scrypt', valid: false, needsRehash: false })).toBe('reject');
    expect(credentialTransition({ kind: 'bcrypt', valid: false, needsRehash: true })).toBe('reject');
    expect(credentialTransition({ kind: 'unknown', valid: false, needsRehash: true })).toBe('reject');
  });
});

describe('domínio: política de MFA (D-03)', () => {
  it('whenNoFactor_thenCreate', () => {
    expect(enrollmentDecision([])).toBe('create');
  });

  it('whenUnverified_thenReuse', () => {
    expect(enrollmentDecision([factor()])).toBe('reuse-unverified');
  });

  it('whenVerified_thenAlreadyVerified', () => {
    expect(enrollmentDecision([factor({ verifiedAt: new Date() })])).toBe('already-verified');
    expect(hasVerifiedFactor([factor({ verifiedAt: new Date() })])).toBe(true);
  });

  it('whenFactorVerified_thenUnenrollDenied', () => {
    expect(canUnenroll(factor())).toBe(true);
    expect(canUnenroll(factor({ verifiedAt: new Date() }))).toBe(false);
  });
});
