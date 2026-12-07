import { describe, expect, it } from 'vitest';
import {
  authFlowErrorEnvelope,
  checkResponse,
  controlPlaneCheckResponse,
  operatorLoginRequest,
  operatorMfaChallengeRequest,
  operatorMfaFactor,
  operatorMfaFactorsEnvelope,
  operatorMfaUnenrollRequest,
  operatorMfaVerifyRequest,
  operatorSessionEnvelope,
  refreshRequest,
} from '../index';

const UUID = '123e4567-e89b-12d3-a456-426614174000';

/** `strictObject` rejeita campo extra; o texto do issue nomeia a chave. */
function rejectionNames(schema: { safeParse(value: unknown): { success: boolean; error?: unknown } }, value: unknown, field: string): void {
  const result = schema.safeParse(value);
  expect(result.success).toBe(false);
  expect(JSON.stringify(result.error)).toContain(field);
}

describe('contrato v1 aditivo do operador (RF-01/D-06)', () => {
  it('whenValidOperatorPayloads_thenEnvelopesParse', () => {
    expect(operatorLoginRequest.safeParse({ email: 'op@atlas.test', password: 'x' }).success).toBe(true);
    expect(refreshRequest.safeParse({ refreshToken: 'opaco' }).success).toBe(true);
    expect(
      operatorSessionEnvelope.safeParse({
        version: 'v1',
        data: { id: 'sub-1', role: 'super_admin', mfa: true, aal: 'aal2' },
      }).success,
    ).toBe(true);
    expect(
      operatorMfaFactorsEnvelope.safeParse({
        version: 'v1',
        data: [{ id: UUID, status: 'verified', friendlyName: 'Atlas Internal' }],
      }).success,
    ).toBe(true);
    expect(operatorMfaChallengeRequest.safeParse({ factorId: UUID }).success).toBe(true);
    expect(
      operatorMfaVerifyRequest.safeParse({ factorId: UUID, challengeId: UUID, code: '123456' })
        .success,
    ).toBe(true);
    expect(operatorMfaUnenrollRequest.safeParse({ factorId: UUID }).success).toBe(true);
  });

  it('whenOwnerOrAuthorityFieldInRequest_thenRejectedNamingTheField', () => {
    rejectionNames(operatorLoginRequest, { email: 'op@atlas.test', password: 'x', user_id: 'u' }, 'user_id');
    rejectionNames(operatorLoginRequest, { email: 'op@atlas.test', password: 'x', sub: 'u' }, 'sub');
    rejectionNames(operatorLoginRequest, { email: 'op@atlas.test', password: 'x', tenant_id: 't' }, 'tenant_id');
    rejectionNames(operatorLoginRequest, { email: 'op@atlas.test', password: 'x', role: 'super_admin' }, 'role');
    rejectionNames(operatorLoginRequest, { email: 'op@atlas.test', password: 'x', mfa: true }, 'mfa');
    rejectionNames(operatorLoginRequest, { email: 'op@atlas.test', password: 'x', aal: 'aal2' }, 'aal');
    rejectionNames(operatorMfaVerifyRequest, { factorId: UUID, challengeId: UUID, code: '123456', aal: 'aal2' }, 'aal');
    rejectionNames(operatorMfaChallengeRequest, { factorId: UUID, mfa: true }, 'mfa');
  });

  it('whenLoginPasswordShort_thenLegacyAcceptedButEmptyRejected', () => {
    expect(operatorLoginRequest.safeParse({ email: 'op@atlas.test', password: 'a' }).success).toBe(true);
    expect(operatorLoginRequest.safeParse({ email: 'op@atlas.test', password: '' }).success).toBe(false);
  });

  it('whenCheckResponseCompared_thenExistingClienteSchemaIsIntact', () => {
    expect(checkResponse.safeParse({ authorized: true, context: 'cliente', role: 'admin' }).success).toBe(true);
    expect(checkResponse.safeParse({ authorized: true, context: 'control-plane', role: 'admin' }).success).toBe(false);
    expect(
      controlPlaneCheckResponse.safeParse({ authorized: true, context: 'control-plane', role: 'super_admin' })
        .success,
    ).toBe(true);
    expect(controlPlaneCheckResponse.safeParse({ authorized: true, context: 'cliente', role: 'x' }).success).toBe(false);
  });

  it('whenMfaFactorRead_thenNoSecretFieldLeaks', () => {
    expect(operatorMfaFactor.safeParse({ id: UUID, status: 'unverified', friendlyName: null }).success).toBe(true);
    rejectionNames(operatorMfaFactor, { id: UUID, status: 'verified', friendlyName: 'x', secret: 's' }, 'secret');
  });

  it('whenAalValueInvalid_thenSessionRejected', () => {
    expect(
      operatorSessionEnvelope.safeParse({
        version: 'v1',
        data: { id: 'sub-1', role: 'super_admin', mfa: false, aal: 'aal3' },
      }).success,
    ).toBe(false);
    expect(
      operatorSessionEnvelope.safeParse({
        version: 'v1',
        data: { id: 'sub-1', role: 'super_admin', mfa: false, aal: 'aal1', email: 'x@y.z' },
      }).success,
    ).toBe(false);
  });

  it('whenErrorEnvelopeReused_thenNoPiiAndVersioned', () => {
    const parsed = authFlowErrorEnvelope.safeParse({
      version: 'v1',
      error: 'operator-invalid-credentials',
      field: 'password',
    });
    expect(parsed.success).toBe(true);
    expect(authFlowErrorEnvelope.safeParse({ version: 'v2', error: 'x' }).success).toBe(false);
  });
});
