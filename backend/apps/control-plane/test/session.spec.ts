import { describe, expect, it } from 'vitest';
import {
  assertSession,
  createInMemorySessionStore,
} from '../src/auth/session-store';
import type { Principal } from '../src/auth/token-verifier';

const principal: Principal = {
  sub: 'u-1',
  role: 'admin',
  context: 'control-plane',
  jti: 'jti-1',
  mfa: false,
  aal: 'aal1',
};

describe('sessão: revogação e MFA explícitos (A2)', () => {
  it('whenJtiRevoked_thenSessionIsRejected', async () => {
    const store = createInMemorySessionStore();
    await store.revoke('u-1', 'jti-1');
    await expect(assertSession(principal, store)).rejects.toThrow(/revogada/);
  });

  it('whenRoleRequiresMfaAndClaimMissing_thenSessionIsRejected', async () => {
    const store = createInMemorySessionStore();
    await expect(
      assertSession({ ...principal, role: 'super_admin' }, store),
    ).rejects.toThrow(/MFA/);
  });

  it('whenMfaEnrolled_thenSessionIsAccepted', async () => {
    const store = createInMemorySessionStore();
    store.enrollMfa('u-1');
    await expect(
      assertSession({ ...principal, mfa: true, aal: 'aal2' }, store),
    ).resolves.toBeUndefined();
  });

  it('whenFreshSession_thenSessionIsAccepted', async () => {
    await expect(assertSession(principal, createInMemorySessionStore())).resolves.toBeUndefined();
  });

  it('whenMfaBootstrapRoute_thenPendingMfaIsAllowed', async () => {
    await expect(
      assertSession(
        { ...principal, role: 'super_admin' },
        createInMemorySessionStore(),
        { requireMfa: false },
      ),
    ).resolves.toBeUndefined();
  });

  it('whenOperatorInactive_thenSessionIsRejectedEvenOnBootstrapRoute', async () => {
    const store = createInMemorySessionStore();
    const inactive = { ...store, isActive: async () => false };
    await expect(
      assertSession(principal, inactive, { requireMfa: false }),
    ).rejects.toThrow(/inválida/);
  });

  it('whenGuardInspectsCanActivate_thenItIsAsync', async () => {
    const { AuthGuard } = await import('../src/auth/auth.guard');
    expect(AuthGuard.prototype.canActivate.constructor.name).toBe('AsyncFunction');
  });
});
