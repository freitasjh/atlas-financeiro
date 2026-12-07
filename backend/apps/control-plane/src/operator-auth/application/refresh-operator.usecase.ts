import { hashRefreshToken, type RefreshFailureReason } from '@security/refresh-token';
import { OperatorAuthError, type OperatorAuthErrorCode } from '../domain/errors';
import type { AccessTokenIssuer, AuthTtlConfig, RefreshRepository } from '../domain/ports';
import type { SessionTokens } from './login-operator.usecase';

function codeFor(reason: RefreshFailureReason): OperatorAuthErrorCode {
  switch (reason) {
    case 'expired':
      return 'operator-refresh-expired';
    case 'reuse':
      return 'operator-refresh-reuse';
    case 'family-revoked':
      return 'operator-refresh-family-revoked';
    default:
      return 'operator-refresh-invalid';
  }
}

/** D-04: rotação atômica em DB; reuso revoga a família inteira. */
export class RefreshOperatorUseCase {
  constructor(
    private readonly refresh: RefreshRepository,
    private readonly tokens: AccessTokenIssuer,
    private readonly ttl: AuthTtlConfig,
  ) {}

  async execute(refreshToken: string): Promise<SessionTokens> {
    const outcome = await this.refresh.rotate(
      hashRefreshToken(refreshToken),
      this.ttl.refreshTtlSeconds,
    );
    if (outcome.kind === 'failed') {
      throw new OperatorAuthError(codeFor(outcome.reason), 401);
    }
    const issued = outcome.issued;
    const access = this.tokens.issue({
      sub: issued.sub,
      role: issued.role,
      mfa: issued.mfa,
      jti: issued.jti,
    });
    return {
      accessToken: access.accessToken,
      refreshToken: issued.refreshToken,
      expiresIn: access.expiresIn,
    };
  }
}
