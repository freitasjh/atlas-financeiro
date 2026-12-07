import { OperatorAuthError } from '../domain/errors';
import type { OperatorRepository, RefreshRepository } from '../domain/ports';
import { toSessionSnapshot } from '../domain/session-policy';
import type { OperatorSessionSnapshot } from '../domain/types';

/**
 * Sessão do operador: só id, papel e MFA/aal DERIVADOS DA SESSÃO (família do
 * refresh dona do access `jti`), nunca de `EXISTS(verified_at)`.
 */
export class ReadOperatorSessionUseCase {
  constructor(
    private readonly operators: OperatorRepository,
    private readonly refresh: RefreshRepository,
  ) {}

  async execute(sub: string, accessJti?: string): Promise<OperatorSessionSnapshot> {
    const identity = await this.operators.findIdentityBySub(sub);
    if (identity === undefined || !identity.active) {
      throw new OperatorAuthError('operator-session-denied', 401);
    }
    const mfa = await this.refresh.isMfaVerified(sub, accessJti);
    return toSessionSnapshot(identity, mfa);
  }
}
