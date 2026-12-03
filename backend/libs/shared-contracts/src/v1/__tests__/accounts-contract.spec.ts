import { describe, expect, it } from 'vitest';
import {
  setDefaultAccountRequest,
  setDefaultAccountResponse,
} from '../index';

const ACCOUNT_ID = '00000000-0000-4000-8000-000000000001';

/**
 * RF-02 / RF-04 — acréscimo aditivo ao v1: sem envelope, resposta z.void()
 * (204 sem corpo) e dono nunca aceito no payload.
 */
describe('contrato v1 aditivo de accounts (RF-02/RF-04)', () => {
  it('whenValidRequest_thenParsesOnlyAccountId', () => {
    const parsed = setDefaultAccountRequest.parse({ accountId: ACCOUNT_ID });

    expect(parsed).toEqual({ accountId: ACCOUNT_ID });
    expect(Object.keys(setDefaultAccountRequest.shape)).toEqual(['accountId']);
  });

  it('whenExtraOwnerField_thenStrictObjectRejectsNamingField', () => {
    const result = setDefaultAccountRequest.safeParse({
      accountId: ACCOUNT_ID,
      userId: 'dono-vindo-do-payload',
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.message).toContain('userId');
      expect(result.error.issues.some((issue) => issue.code === 'unrecognized_keys')).toBe(true);
    }
  });

  it('whenTenantFieldPresent_thenStrictObjectRejectsNamingField', () => {
    const result = setDefaultAccountRequest.safeParse({
      accountId: ACCOUNT_ID,
      tenantId: 'tenant-vindo-do-payload',
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.message).toContain('tenantId');
    }
  });

  it('whenAccountIdIsNotUuid_thenRejectsNamingField', () => {
    const result = setDefaultAccountRequest.safeParse({ accountId: 'nao-e-uuid' });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.map((issue) => issue.path.join('.'))).toContain('accountId');
    }
  });

  it('whenAccountIdMissing_thenRejects', () => {
    expect(setDefaultAccountRequest.safeParse({}).success).toBe(false);
  });

  it('whenResponseIsVoid_thenAcceptsNoContentAndRejectsEnvelope', () => {
    expect(setDefaultAccountResponse.safeParse(undefined).success).toBe(true);
    expect(setDefaultAccountResponse.safeParse(null).success).toBe(false);
    expect(
      setDefaultAccountResponse.safeParse({ version: 'v1', data: {} }).success,
    ).toBe(false);
  });
});
