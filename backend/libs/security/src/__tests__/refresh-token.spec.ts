import { describe, expect, it } from 'vitest';
import {
  decideRefreshTransition,
  generateOpaqueRefresh,
  hashRefreshToken,
} from '../refresh-token';

describe('libs/security — primitivas puras de refresh (Q-02)', () => {
  it('whenOpaqueGenerated_thenCspRngBase64urlWithoutDots', () => {
    const first = generateOpaqueRefresh();
    const second = generateOpaqueRefresh();
    expect(first).not.toBe(second);
    expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(first.split('.')).toHaveLength(1);
  });

  it('whenOpaqueHashed_thenSha256HexOnly', () => {
    const opaque = 'token-opaco';
    expect(hashRefreshToken(opaque)).toBe(
      '4b41146b12af81ea5c1ee817eff10792618d473ed4c237b102599119af34e76c',
    );
    expect(hashRefreshToken(opaque)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashRefreshToken(opaque)).not.toBe(opaque);
  });

  it('whenStateActive_thenRotate', () => {
    expect(decideRefreshTransition({ found: true, estado: 'ativo', expired: false })).toBe('rotate');
  });

  it('whenStateMissing_thenInvalid', () => {
    expect(decideRefreshTransition({ found: false })).toBe('invalid');
  });

  it('whenStateUsed_thenReuse', () => {
    expect(decideRefreshTransition({ found: true, estado: 'usado' })).toBe('reuse');
  });

  it('whenStateRevoked_thenFamilyRevoked', () => {
    expect(decideRefreshTransition({ found: true, estado: 'revogado' })).toBe('family-revoked');
  });

  it('whenActiveButExpired_thenExpired', () => {
    expect(decideRefreshTransition({ found: true, estado: 'ativo', expired: true })).toBe('expired');
  });

  it('whenUnknownState_thenInvalid', () => {
    expect(decideRefreshTransition({ found: true, estado: 'desconhecido' })).toBe('invalid');
  });
});
