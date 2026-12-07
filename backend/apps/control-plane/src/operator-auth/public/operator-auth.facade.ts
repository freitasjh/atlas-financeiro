import type {
  LoginOperatorUseCase,
  SessionTokens,
} from '../application/login-operator.usecase';
import type { LogoutOperatorUseCase } from '../application/logout-operator.usecase';
import type {
  ChallengeMfaUseCase,
  EnrollMfaUseCase,
  ListMfaFactorsUseCase,
  PublicMfaFactor,
  TotpEnrollment,
  UnenrollMfaUseCase,
  VerifyMfaUseCase,
} from '../application/mfa.usecases';
import type { ReadOperatorSessionUseCase } from '../application/read-operator-session.usecase';
import type { RefreshOperatorUseCase } from '../application/refresh-operator.usecase';
import type { LoginThrottlePort } from '../domain/ports';
import type { OperatorSessionSnapshot } from '../domain/types';

export interface OperatorAuthFacadeDeps {
  readonly login: LoginOperatorUseCase;
  readonly refresh: RefreshOperatorUseCase;
  readonly logout: LogoutOperatorUseCase;
  readonly session: ReadOperatorSessionUseCase;
  readonly listFactors: ListMfaFactorsUseCase;
  readonly enroll: EnrollMfaUseCase;
  readonly challenge: ChallengeMfaUseCase;
  readonly verify: VerifyMfaUseCase;
  readonly unenroll: UnenrollMfaUseCase;
  readonly throttle: LoginThrottlePort;
}

/**
 * API pública do módulo `operator-auth`: única superfície importável por
 * outros módulos (Spring Modulith: public API). Nenhum tipo de adapter sai.
 */
export class OperatorAuthFacade {
  constructor(private readonly deps: OperatorAuthFacadeDeps) {}

  login(input: { email: string; password: string; ip: string }): Promise<SessionTokens> {
    return this.deps.throttle.withTicket(input.ip, () =>
      this.deps.login.execute({ email: input.email, password: input.password }),
    );
  }

  refresh(refreshToken: string): Promise<SessionTokens> {
    return this.deps.refresh.execute(refreshToken);
  }

  logout(input: { sub: string; jti?: string; refreshToken: string }): Promise<{ revoked: true }> {
    return this.deps.logout.execute(input);
  }

  session(sub: string, accessJti?: string): Promise<OperatorSessionSnapshot> {
    return this.deps.session.execute(sub, accessJti);
  }

  listFactors(sub: string): Promise<PublicMfaFactor[]> {
    return this.deps.listFactors.execute(sub);
  }

  enroll(sub: string): Promise<TotpEnrollment> {
    return this.deps.enroll.execute(sub);
  }

  challenge(sub: string, factorId: string): Promise<{ challengeId: string }> {
    return this.deps.challenge.execute(sub, factorId);
  }

  verify(input: {
    sub: string;
    factorId: string;
    challengeId: string;
    code: string;
    accessJti?: string;
    ip: string;
  }): Promise<{ verified: true; aal: 'aal2' }> {
    // Mesmo limite de requisição do login, com chave própria por operador+IP:
    // o verify não fica sem limitação.
    return this.deps.throttle.withTicket(`mfa:${input.sub}:${input.ip}`, () =>
      this.deps.verify.execute(input),
    );
  }

  unenroll(sub: string, factorId: string): Promise<{ updated: true }> {
    return this.deps.unenroll.execute(sub, factorId);
  }
}
