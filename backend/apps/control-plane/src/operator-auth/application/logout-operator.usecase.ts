import { hashRefreshToken } from '@security/refresh-token';
import type { RefreshRepository } from '../domain/ports';

export interface AccessRevocationPort {
  revoke(sub: string, jti: string, motivo: string): Promise<void>;
}

/** Logout idempotente: revoga o jti do access e a família do refresh apresentado. */
export class LogoutOperatorUseCase {
  constructor(
    private readonly refresh: RefreshRepository,
    private readonly revocations: AccessRevocationPort,
  ) {}

  async execute(input: {
    sub: string;
    jti?: string;
    refreshToken: string;
  }): Promise<{ revoked: true }> {
    if (input.jti !== undefined) {
      await this.revocations.revoke(input.sub, input.jti, 'logout');
    }
    await this.refresh.revokeFamilyByToken(hashRefreshToken(input.refreshToken), input.sub);
    return { revoked: true };
  }
}
