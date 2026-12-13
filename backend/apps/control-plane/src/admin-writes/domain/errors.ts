/**
 * Erros nomeados das escritas admin. Nenhuma mensagem carrega documento,
 * e-mail, token, identificador do ator ou valor de entrada (SPEC §4).
 */
export type AdminWriteErrorCode =
  | 'operator-unauthenticated'
  | 'operator-mfa-required'
  | 'operator-not-admin'
  | 'tenant-reason-invalid'
  | 'tenant-plan-invalid'
  | 'tenant-status-invalid'
  | 'override-resource-invalid'
  | 'override-reason-too-short'
  | 'tenant-onboarding-acceptance-manual'
  | 'acceptance-version-invalid'
  | 'tenant-not-found'
  | 'subscription-not-found'
  | 'invite-not-pending'
  | 'tenant-onboarding-membership-role-manual'
  | 'subscription-canceled-readonly'
  | 'tenant-onboarding-subscription-state-manual'
  | 'admin-write-invalid-request'
  | 'admin-write-failed';

export class AdminWriteError extends Error {
  constructor(
    readonly code: AdminWriteErrorCode,
    readonly status: number,
    readonly field?: string,
  ) {
    super(code);
    this.name = 'AdminWriteError';
  }

  toEnvelope(): { version: 'v1'; error: AdminWriteErrorCode; field?: string } {
    return this.field
      ? { version: 'v1', error: this.code, field: this.field }
      : { version: 'v1', error: this.code };
  }
}
