import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  operatorRecoveryCodeConsumeEnvelope,
  operatorRecoveryCodeConsumeOutcome,
  operatorRecoveryCodeConsumeRequest,
  operatorRecoveryCodeGenerateRequest,
  operatorRecoveryCodeListEnvelope,
  operatorRecoveryCodeListResponse,
  operatorRecoveryCodeStatusEnvelope,
  operatorRecoveryCodesRegenerateEnvelope,
  operatorRecoveryCodesRegenerateRequest,
  operatorSessionEnvelope,
} from '@shared/v1';

const CODE = 'abcdefghijklmnopqrstuvwx'; // 24 chars base32 minúsculos válidos? (a-x sem 0/1/8/9)
const CODES = Array.from({ length: 10 }, (_, i) => CODE.slice(0, 23) + String.fromCharCode(97 + i));

describe('contrato v1 recovery-codes (RF-04)', () => {
  it('whenValidPayloads_thenFourSchemasParseUnderV1Envelope', () => {
    expect(operatorRecoveryCodeGenerateRequest.safeParse({}).success).toBe(true);
    const list = { version: 'v1', data: { setId: randomUUID(), codes: CODES } };
    expect(operatorRecoveryCodeListEnvelope.safeParse(list).success).toBe(true);
    expect(operatorRecoveryCodeListResponse.safeParse(list.data).success).toBe(true);
    expect(operatorRecoveryCodesRegenerateEnvelope.safeParse(list).success).toBe(true);
    const status = {
      version: 'v1',
      data: {
        total: 10,
        remaining: 9,
        low: false,
        codes: CODES.map(() => ({ id: randomUUID(), usedAt: null })),
      },
    };
    expect(operatorRecoveryCodeStatusEnvelope.safeParse(status).success).toBe(true);
    expect(operatorRecoveryCodesRegenerateRequest.safeParse({ confirmation: 'REVOGAR_CODIGOS_ATUAIS' }).success).toBe(true);
    expect(operatorRecoveryCodesRegenerateRequest.safeParse({}).success).toBe(true);
    expect(operatorRecoveryCodeConsumeRequest.safeParse({ code: CODE }).success).toBe(true);
    expect(operatorRecoveryCodeConsumeEnvelope.safeParse({ version: 'v1', data: { ok: true, remaining: 9 } }).success).toBe(true);
    expect(
      operatorRecoveryCodeConsumeEnvelope.safeParse({
        version: 'v1',
        data: { ok: false, error: 'mfa-recovery-locked', retryAfterSeconds: 900 },
      }).success,
    ).toBe(true);
    expect(
      operatorRecoveryCodeConsumeEnvelope.safeParse({
        version: 'v1',
        data: { ok: false, error: 'mfa-recovery-code-invalid', attemptsRemaining: 4 },
      }).success,
    ).toBe(true);
  });

  it('whenOwnerFieldPresent_thenRejectedNamingField', () => {
    for (const field of ['user_id', 'userId', 'sub', 'owner', 'role', 'mfa', 'aal', 'p_actor', 'session_id', 'sessionId']) {
      const gen = operatorRecoveryCodeGenerateRequest.safeParse({ [field]: 'x' });
      expect(gen.success, field).toBe(false);
      if (!gen.success) expect(JSON.stringify(gen.error.issues)).toContain(field);
      const consume = operatorRecoveryCodeConsumeRequest.safeParse({ code: CODE, [field]: 'x' });
      expect(consume.success, field).toBe(false);
      const regen = operatorRecoveryCodesRegenerateRequest.safeParse({ confirmation: 'x', [field]: 'y' });
      expect(regen.success, field).toBe(false);
    }
  });

  it('whenCodeListSizeDiffersFromTen_thenResponseRejected', () => {
    expect(operatorRecoveryCodeListResponse.safeParse({ setId: randomUUID(), codes: CODES.slice(0, 9) }).success).toBe(false);
    expect(operatorRecoveryCodeListResponse.safeParse({ setId: randomUUID(), codes: [...CODES, CODE] }).success).toBe(false);
    expect(operatorRecoveryCodeListResponse.safeParse({ setId: randomUUID(), codes: CODES.map(() => 'INVALIDO!') }).success).toBe(false);
  });

  it('whenConsumeOutcomeInconsistent_thenRejected', () => {
    expect(operatorRecoveryCodeConsumeOutcome.safeParse({ ok: true, error: 'x' }).success).toBe(false);
    expect(operatorRecoveryCodeConsumeOutcome.safeParse({ ok: false, error: 'mfa-recovery-unknown' }).success).toBe(false);
    expect(operatorRecoveryCodeConsumeOutcome.safeParse({ ok: false, error: 'mfa-recovery-locked', attemptsRemaining: 9 }).success).toBe(false);
  });

  it('whenSessionSchemaRead_thenUnchangedShape', () => {
    // operatorSessionEnvelope intocado: parseia só {id, role, mfa, aal}.
    expect(operatorSessionEnvelope.safeParse({ version: 'v1', data: { id: 'x', role: 'super_admin', mfa: true, aal: 'aal2' } }).success).toBe(true);
    expect(operatorSessionEnvelope.safeParse({ version: 'v1', data: { id: 'x', role: 'super_admin', mfa: true, aal: 'aal2', extra: 1 } }).success).toBe(false);
  });
});
