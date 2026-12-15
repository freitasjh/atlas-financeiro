import { AdminInviteError } from './errors';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function assertValidInviteEmail(email: string): string {
  if (typeof email !== 'string' || email.length > 254 || !EMAIL_PATTERN.test(email)) {
    throw new AdminInviteError('admin-invite-invalid-request', 400, 'email');
  }
  return email;
}

export function assertValidTargetUserId(userId: string): string {
  if (typeof userId !== 'string' || !UUID_PATTERN.test(userId)) {
    throw new AdminInviteError('admin-invite-invalid-request', 400, 'userId');
  }
  return userId;
}

/** Conta o não-encontrado do provedor sem vazar forma do erro cru. */
export function isAuthUserNotFound(error: unknown): boolean {
  return error instanceof Error && error.name === 'AuthUserNotFoundError';
}
