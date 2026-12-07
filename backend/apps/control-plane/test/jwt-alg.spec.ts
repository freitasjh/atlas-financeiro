import { describe, expect, it } from 'vitest';
import { validateJwtKeyring, verifyToken } from '../src/auth/token-verifier';
import { configureEnv, signToken, testKeyring, unsignedToken } from './support/setup';

describe('JWT alg fixo ES256 no app control-plane (S1)', () => {
  const env = configureEnv();
  const keyring = testKeyring(env);

  it('whenValidEs256Token_thenPrincipalIsReturned', () => {
    const token = signToken(env, { sub: 'u-1', role: 'super_admin', mfa: true });
    const principal = verifyToken(token, keyring);
    expect(principal.role).toBe('super_admin');
    expect(principal.context).toBe('control-plane');
    expect(principal.mfa).toBe(true);
    expect(principal.aal).toBe('aal2');
  });

  it('whenMfaFalse_thenAalIsAal1EvenIfPayloadForged', () => {
    const token = signToken(env, { sub: 'u-1', role: 'super_admin', mfa: false, aal: 'aal2' });
    const principal = verifyToken(token, keyring);
    expect(principal.mfa).toBe(false);
    expect(principal.aal).toBe('aal1');
  });

  it('whenAlgNone_thenTokenIsRejected', () => {
    expect(() => verifyToken(unsignedToken({ sub: 'u-1', role: 'super_admin' }), keyring)).toThrow();
  });

  it('whenAlgHs256WithSameLengthSecret_thenTokenIsRejected', () => {
    const token = signToken(env, { sub: 'u-1', role: 'super_admin' }, { algorithm: 'HS256' });
    expect(() => verifyToken(token, keyring)).toThrow();
  });

  it('whenIssuerDiffers_thenTokenIsRejected', () => {
    const token = signToken(env, { sub: 'u-1', role: 'super_admin' }, {
      issuer: 'https://issuer.test/cliente',
      audience: 'atlas-cliente',
    });
    expect(() => verifyToken(token, keyring)).toThrow();
  });

  it('whenAudienceDiffers_thenTokenIsRejected', () => {
    const token = signToken(env, { sub: 'u-1', role: 'super_admin' }, {
      audience: 'atlas-cliente',
    });
    expect(() => verifyToken(token, keyring)).toThrow();
  });

  it('whenEs256KeyConfigured_thenKeyringValidationPasses', () => {
    expect(() => validateJwtKeyring(keyring)).not.toThrow();
  });
});
