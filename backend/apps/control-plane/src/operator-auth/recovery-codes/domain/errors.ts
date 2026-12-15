/**
 * Erros nomeados dos recovery-codes. Nenhuma mensagem carrega código, hash,
 * token, segredo ou identificador de dono (SPEC §4/NFR-02).
 */
export type RecoveryCodeErrorCode =
  | 'mfa-recovery-active-set-conflict'
  | 'mfa-recovery-confirmation-required'
  | 'mfa-recovery-no-active-set'
  | 'operator-recovery-invalid-request'
  | 'mfa-recovery-failed';

export class RecoveryCodeError extends Error {
  constructor(
    readonly code: RecoveryCodeErrorCode,
    readonly status: number,
    readonly field?: string,
  ) {
    super(code);
    this.name = 'RecoveryCodeError';
  }

  toEnvelope(): { version: 'v1'; error: RecoveryCodeErrorCode; field?: string } {
    return this.field
      ? { version: 'v1', error: this.code, field: this.field }
      : { version: 'v1', error: this.code };
  }
}
