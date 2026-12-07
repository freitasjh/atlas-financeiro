import { credentialTransition } from '../domain/credential-policy';
import { OperatorAuthError } from '../domain/errors';
import type {
  AccessTokenIssuer,
  AuthTtlConfig,
  OperatorRepository,
  PasswordVerifier,
  RefreshRepository,
} from '../domain/ports';

export interface LoginInput {
  readonly email: string;
  readonly password: string;
}

export interface SessionTokens {
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly expiresIn: number;
}

function invalidCredentials(): OperatorAuthError {
  return new OperatorAuthError('operator-invalid-credentials', 401);
}

/**
 * D-02: verifica scrypt; hash legado (bcrypt) é aceito uma vez e regravado
 * como scrypt no sucesso, preservando `sub`. Operador inexistente/inativo e
 * senha errada respondem igual, com derivação descartável para tempo uniforme.
 */
export class LoginOperatorUseCase {
  constructor(
    private readonly operators: OperatorRepository,
    private readonly passwords: PasswordVerifier,
    private readonly refresh: RefreshRepository,
    private readonly tokens: AccessTokenIssuer,
    private readonly ttl: AuthTtlConfig,
  ) {}

  async execute(input: LoginInput): Promise<SessionTokens> {
    const sub = await this.operators.findSubByEmail(input.email);
    if (sub === undefined) {
      await this.passwords.verifyDummy(input.password);
      throw invalidCredentials();
    }
    const credential = await this.operators.findCredentialBySub(sub);
    if (credential === undefined) {
      await this.passwords.verifyDummy(input.password);
      throw invalidCredentials();
    }

    const kind = this.passwords.classify(credential.passwordHash);
    let valid = false;
    try {
      valid = await this.passwords.verify(input.password, credential.passwordHash);
    } catch {
      valid = false; // hash ilegível não é credencial válida; sem PII no erro.
    }
    const transition = credentialTransition({
      kind,
      valid,
      needsRehash: this.passwords.needsRehash(credential.passwordHash),
    });
    if (transition === 'reject' || !credential.active) throw invalidCredentials();

    const rehashPasswordTo =
      transition === 'accept-and-rehash'
        ? await this.passwords.hashForMigration(input.password)
        : undefined;

    const issued = await this.refresh.issue(sub, this.ttl.refreshTtlSeconds, {
      rehashPasswordTo,
    });
    const access = this.tokens.issue({
      sub,
      role: credential.role,
      // Nunca aal2 no login: o segundo fator é provado por sessão no verify.
      mfa: false,
      jti: issued.jti,
    });
    return {
      accessToken: access.accessToken,
      refreshToken: issued.refreshToken,
      expiresIn: access.expiresIn,
    };
  }
}
