/**
 * Erros nomeados de convite/exclusão. Nenhuma mensagem carrega e-mail,
 * token, segredo, identificador do ator ou detalhe do provedor.
 */
export type AdminInviteErrorCode =
  | 'admin-invite-invalid-request'
  | 'admin-invite-failed'
  | 'invite-rate-limited'
  | 'invite-not-pending';

export class AdminInviteError extends Error {
  constructor(
    readonly code: AdminInviteErrorCode,
    readonly status: number,
    readonly field?: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(code);
    this.name = 'AdminInviteError';
  }

  toEnvelope(): { version: 'v1'; error: AdminInviteErrorCode; field?: string } {
    return this.field
      ? { version: 'v1', error: this.code, field: this.field }
      : { version: 'v1', error: this.code };
  }
}

/** Marcador do port Auth: usuário ausente no provedor (delete idempotente). */
export class AuthUserNotFoundError extends Error {
  constructor() {
    super('auth-user-not-found');
    this.name = 'AuthUserNotFoundError';
  }
}

/** Marcador do port Auth: falha do provedor sem detalhe vazável. */
export class AuthProviderError extends Error {
  constructor() {
    super('auth-provider-failed');
    this.name = 'AuthProviderError';
  }
}

export function rateLimited(retryAfterSeconds = 60): AdminInviteError {
  return new AdminInviteError('invite-rate-limited', 429, undefined, retryAfterSeconds);
}

export function inviteFailed(status = 500): AdminInviteError {
  return new AdminInviteError('admin-invite-failed', status);
}
