import { deriveAal } from '@security/session-claims';
import type { OperatorIdentity, OperatorSessionSnapshot } from './types';

/** Papel canônico único (RF-07): o nome legado sem underscore não é usado em código novo. */
export const MFA_REQUIRED_ROLES = ['super_admin'] as const;
export const OPERATOR_ROLE = 'super_admin' as const;

export { deriveAal };

export function requiresMfa(role: string): boolean {
  return (MFA_REQUIRED_ROLES as readonly string[]).includes(role);
}

export function toSessionSnapshot(
  identity: OperatorIdentity,
  mfaVerifiedInSession: boolean,
): OperatorSessionSnapshot {
  return {
    id: identity.sub,
    role: identity.role,
    mfa: mfaVerifiedInSession,
    aal: deriveAal(mfaVerifiedInSession),
  };
}
