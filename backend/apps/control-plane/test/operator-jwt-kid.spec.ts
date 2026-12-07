import { generateKeyPairSync } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { describe, expect, it } from 'vitest';
import {
  KEY_OVERLAP_MIN_SECONDS,
  buildJwtKeyring,
  earliestKeyRetirement,
} from '../src/auth/jwt-keyring';
import { OperatorTokenIssuer } from '../src/auth/token-issuer';
import { readKid, verifyToken } from '../src/auth/token-verifier';

function keyPair(): string {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  return privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
}

const K1 = keyPair();
const K2 = keyPair();
const K3 = keyPair();

function keyring(keys: Record<string, string>, activeKid: string) {
  return buildJwtKeyring(
    new ConfigService({
      CONTROL_PLANE_JWT_ISSUER: 'https://issuer.test/control-plane',
      CONTROL_PLANE_JWT_AUDIENCE: 'atlas-control-plane',
      CONTROL_PLANE_JWT_KEYS: JSON.stringify(keys),
      CONTROL_PLANE_JWT_ACTIVE_KID: activeKid,
    }),
  );
}

function issue(kid: string, pem: string): string {
  const service = new JwtService({
    privateKey: pem,
    signOptions: {
      algorithm: 'ES256',
      keyid: kid,
      issuer: 'https://issuer.test/control-plane',
      audience: 'atlas-control-plane',
      expiresIn: 900,
    },
  });
  return service.sign({ sub: 'u-1', role: 'super_admin', context: 'control-plane', mfa: true });
}

describe('ES256 com mapa kid→PEM e rotação (RF-06/D-05)', () => {
  it('whenTokenIssued_thenHeaderCarriesActiveKid', () => {
    const ring = keyring({ k1: K1 }, 'k1');
    const token = new OperatorTokenIssuer(ring).issue({
      sub: 'u-1',
      role: 'super_admin',
      mfa: true,
      jti: 'jti-1',
    });
    expect(readKid(token.accessToken)).toBe('k1');
    expect(verifyToken(token.accessToken, ring).sub).toBe('u-1');
    expect(token.expiresIn).toBe(900);
  });

  it('whenK2Activated_thenK1TokenStillVerifiesAndNewTokenUsesK2', () => {
    const withBoth = keyring({ k1: K1, k2: K2 }, 'k2');
    const oldToken = issue('k1', K1);
    expect(verifyToken(oldToken, withBoth).sub).toBe('u-1');
    const newToken = new OperatorTokenIssuer(withBoth).issue({
      sub: 'u-2',
      role: 'super_admin',
      mfa: false,
      jti: 'jti-2',
    });
    expect(readKid(newToken.accessToken)).toBe('k2');
    expect(verifyToken(newToken.accessToken, withBoth).sub).toBe('u-2');
  });

  it('whenOldKeyRemovedAfterOverlap_thenOldTokenRejected', () => {
    const oldToken = issue('k1', K1);
    const onlyK2 = keyring({ k2: K2 }, 'k2');
    expect(() => verifyToken(oldToken, onlyK2)).toThrow();
  });

  it('whenKidUnknown_thenRejected', () => {
    const ring = keyring({ k1: K1 }, 'k1');
    expect(() => verifyToken(issue('k3', K3), ring)).toThrow();
  });

  it('whenTokenHasNoKid_thenRejected', () => {
    const ring = keyring({ k1: K1 }, 'k1');
    const service = new JwtService({
      privateKey: K1,
      signOptions: {
        algorithm: 'ES256',
        issuer: 'https://issuer.test/control-plane',
        audience: 'atlas-control-plane',
        expiresIn: 900,
      },
    });
    const token = service.sign({ sub: 'u-1', role: 'super_admin', context: 'control-plane' });
    expect(readKid(token)).toBeUndefined();
    expect(() => verifyToken(token, ring)).toThrow();
  });

  it('whenOverlapWindowComputed_thenAtLeastAccessTtlPlusMargin', () => {
    expect(KEY_OVERLAP_MIN_SECONDS).toBeGreaterThanOrEqual(900);
    const activatedAt = new Date('2026-12-06T00:00:00Z');
    expect(earliestKeyRetirement(activatedAt).getTime() - activatedAt.getTime()).toBe(
      KEY_OVERLAP_MIN_SECONDS * 1000,
    );
  });

  it('whenEnvInvalid_thenBootFails', () => {
    expect(() => keyring({ k1: K1 }, 'ausente')).toThrow(/ativa/);
    expect(() =>
      buildJwtKeyring(
        new ConfigService({
          CONTROL_PLANE_JWT_ISSUER: 'iss',
          CONTROL_PLANE_JWT_AUDIENCE: 'aud',
          CONTROL_PLANE_JWT_KEYS: '{nao-json',
          CONTROL_PLANE_JWT_ACTIVE_KID: 'k1',
        }),
      ),
    ).toThrow(/mapa/);
    expect(() =>
      buildJwtKeyring(
        new ConfigService({
          CONTROL_PLANE_JWT_ISSUER: 'iss',
          CONTROL_PLANE_JWT_AUDIENCE: 'aud',
          CONTROL_PLANE_JWT_KEYS: JSON.stringify({ k1: 'nao-e-pem' }),
          CONTROL_PLANE_JWT_ACTIVE_KID: 'k1',
        }),
      ),
    ).toThrow(/chave JWT inválida/);
  });

  it('whenLegacySingleKey_thenKidIsLegacy', () => {
    const ring = buildJwtKeyring(
      new ConfigService({
        CONTROL_PLANE_JWT_ISSUER: 'iss',
        CONTROL_PLANE_JWT_AUDIENCE: 'aud',
        CONTROL_PLANE_JWT_SECRET: K1,
      }),
    );
    expect(ring.activeKid).toBe('legacy');
    expect([...ring.keys.keys()]).toEqual(['legacy']);
  });
});
