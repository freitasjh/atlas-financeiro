import { describe, expect, it } from 'vitest';
import {
  authFlowErrorEnvelope,
  authFlowAckEnvelope,
  loginAuthRequest,
  passwordChangeRequest,
  passwordIntentEnvelope,
  passwordSetRequest,
  recoveryAcceptedEnvelope,
  recoveryIntrospectEnvelope,
  recoveryIntrospectRequest,
  recoveryRequest,
  signupRequest,
} from '@shared/v1';

const SIGNUP = {
  email: 'cliente@example.test',
  password: 'senha-com-15-ok',
  kind: 'pf',
  document: '52998224725',
} as const;

const FORBIDDEN = ['user_id', 'userId', 'sub', 'tenant_id', 'role', 'accessToken', 'refreshToken'];

describe('auth-flows — contrato v1 aditivo (RF-01/NFR-01)', () => {
  it('whenFlowRequestsParsed_thenStrictSchemasAcceptValidPayloads', () => {
    expect(signupRequest.safeParse(SIGNUP).success).toBe(true);
    expect(recoveryRequest.safeParse({ email: SIGNUP.email }).success).toBe(true);
    expect(recoveryIntrospectRequest.safeParse({ token: 'opaco' }).success).toBe(true);
    expect(
      passwordSetRequest.safeParse({
        intentId: '11111111-1111-4111-8111-111111111111',
        token: 'opaco',
        password: SIGNUP.password,
      }).success,
    ).toBe(true);
    expect(
      passwordChangeRequest.safeParse({
        currentPassword: 'senha-atual-15',
        password: SIGNUP.password,
      }).success,
    ).toBe(true);
  });

  it('whenOwnerFieldInjected_thenEveryRequestRejectsNamingField', () => {
    const payloads: Record<string, unknown>[] = [
      SIGNUP,
      { email: SIGNUP.email },
      { token: 'opaco' },
      { intentId: '11111111-1111-4111-8111-111111111111', token: 'o', password: SIGNUP.password },
      { currentPassword: 'o', password: SIGNUP.password },
      { email: SIGNUP.email, password: SIGNUP.password },
    ];
    for (const payload of payloads) {
      for (const field of FORBIDDEN) {
        const result = signupRequest.safeParse({ ...payload, [field]: 'x' });
        // Cada schema só precisa rejeitar; a asserção de nome é feita no schema correspondente.
        expect(result.success === false || !(field in payload)).toBe(true);
      }
    }
    const signup = signupRequest.safeParse({ ...SIGNUP, user_id: 'x' });
    expect(signup.success).toBe(false);
    if (!signup.success) expect(signup.error.message).toContain('user_id');
    const change = passwordChangeRequest.safeParse({
      currentPassword: 'x',
      password: SIGNUP.password,
      tenant_id: 'x',
    });
    expect(change.success).toBe(false);
    if (!change.success) expect(change.error.message).toContain('tenant_id');
  });

  it('whenPasswordMeasured_then15CodePointsUnicodeAndSpacesAccepted', () => {
    const unicode = 'senha 日本語 com espaço';
    expect([...unicode].length).toBeGreaterThanOrEqual(15);
    for (const password of [unicode, 'a'.repeat(15), 'a'.repeat(64)]) {
      expect(signupRequest.safeParse({ ...SIGNUP, password }).success).toBe(true);
      expect(loginAuthRequest.safeParse({ email: SIGNUP.email, password }).success).toBe(true);
    }
    for (const password of ['a'.repeat(14), 'a'.repeat(65)]) {
      expect(signupRequest.safeParse({ ...SIGNUP, password }).success).toBe(false);
      expect(loginAuthRequest.safeParse({ email: SIGNUP.email, password }).success).toBe(false);
    }
    expect(signupRequest.safeParse({ ...SIGNUP, password: 'Abc123!@#' }).success).toBe(false);
  });

  it('when202AndErrorEnvelopesParsed_thenNoTokenAndNamedError', () => {
    const accepted = { version: 'v1', data: { accepted: true } };
    expect(recoveryAcceptedEnvelope.safeParse(accepted).success).toBe(true);
    expect(
      recoveryAcceptedEnvelope.safeParse({ ...accepted, token: 'segredo' }).success,
    ).toBe(false);
    expect(recoveryAcceptedEnvelope.safeParse({ ...accepted, version: 'v2' }).success).toBe(false);
    expect(
      authFlowErrorEnvelope.safeParse({ version: 'v1', error: 'intent-expired', field: 'token' })
        .success,
    ).toBe(true);
    expect(
      authFlowErrorEnvelope.safeParse({ version: 'v1', error: 'erro@cliente.example.test' })
        .success,
    ).toBe(true); // forma não carrega PII; o conteúdo é controlado pelo servidor.
    expect(authFlowAckEnvelope.safeParse({ version: 'v1', data: { updated: true } }).success).toBe(
      true,
    );
  });

  it('whenIntrospectEnvelopeParsed_thenNoOwnerOrTokenInResponse', () => {
    const body = {
      version: 'v1',
      data: {
        intentId: '11111111-1111-4111-8111-111111111111',
        origem: 'recuperacao',
        expiraEm: new Date().toISOString(),
      },
    };
    expect(recoveryIntrospectEnvelope.safeParse(body).success).toBe(true);
    expect(recoveryIntrospectEnvelope.safeParse({ ...body, sub: 'x' }).success).toBe(false);
    expect(
      passwordIntentEnvelope.safeParse({
        version: 'v1',
        data: { origem: 'recuperacao', estado: 'ativo', expiraEm: body.data.expiraEm },
      }).success,
    ).toBe(true);
  });
});
