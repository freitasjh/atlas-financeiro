/**
 * Erros nomeados do operador. Nenhuma mensagem carrega token, segredo, hash,
 * senha, e-mail ou `sub` (NFR-01/NFR-02 do PRD).
 */
export type OperatorAuthErrorCode =
  | 'operator-invalid-credentials'
  | 'operator-invalid-request'
  | 'operator-rate-limited'
  | 'operator-session-denied'
  | 'operator-refresh-invalid'
  | 'operator-refresh-expired'
  | 'operator-refresh-reuse'
  | 'operator-refresh-family-revoked'
  | 'operator-mfa-not-enrolled'
  | 'operator-mfa-already-enrolled'
  | 'operator-mfa-factor-not-found'
  | 'operator-mfa-code-invalid'
  | 'operator-mfa-replay'
  | 'operator-mfa-challenge-invalid'
  | 'operator-mfa-factor-verified'
  | 'operator-cipher-unavailable';

export class OperatorAuthError extends Error {
  constructor(
    readonly code: OperatorAuthErrorCode,
    readonly status: number,
  ) {
    super(code);
    this.name = 'OperatorAuthError';
  }

  /** Envelope v1 reutilizado; só rótulo fixo, sem detalhe de banco. */
  toEnvelope(): { version: 'v1'; error: OperatorAuthErrorCode } {
    return { version: 'v1', error: this.code };
  }
}
