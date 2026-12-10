/**
 * Erros nomeados das leituras admin. Nenhuma mensagem carrega documento,
 * e-mail, token, identificador do ator ou valor de entrada (SPEC §4).
 */
export type AdminReadErrorCode =
  | 'operator-unauthenticated'
  | 'operator-mfa-required'
  | 'operator-not-admin'
  | 'tenant-not-found'
  | 'tenant-sort-invalid'
  | 'tenant-status-invalid'
  | 'tenant-audit-action-invalid'
  | 'usage-range-invalid'
  | 'usage-tenant-required'
  | 'admin-read-invalid-request'
  | 'plan-limits-missing'
  | 'admin-read-overflow';

export class AdminReadError extends Error {
  constructor(
    readonly code: AdminReadErrorCode,
    readonly status: number,
    readonly field?: string,
  ) {
    super(code);
    this.name = 'AdminReadError';
  }

  toEnvelope(): { version: 'v1'; error: AdminReadErrorCode; field?: string } {
    return this.field
      ? { version: 'v1', error: this.code, field: this.field }
      : { version: 'v1', error: this.code };
  }
}
