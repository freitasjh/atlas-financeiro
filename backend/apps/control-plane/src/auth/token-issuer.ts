import { JwtService } from '@nestjs/jwt';
import { deriveAal } from '@security/session-claims';
import {
  ACCESS_TOKEN_TTL_SECONDS,
  AUTH_CONTEXT,
  type JwtKeyring,
} from './jwt-keyring';

export const ACCESS_TOKEN_ISSUER = 'ACCESS_TOKEN_ISSUER';

export interface IssueAccessTokenInput {
  sub: string;
  role: string;
  mfa: boolean;
  jti: string;
}

export interface IssuedAccessToken {
  accessToken: string;
  expiresIn: number;
}

/** Port de emissão implementado aqui; o domínio só conhece a interface. */
export interface AccessTokenIssuerPort {
  issue(input: IssueAccessTokenInput): IssuedAccessToken;
}

export class OperatorTokenIssuer implements AccessTokenIssuerPort {
  constructor(private readonly keyring: JwtKeyring) {}

  issue(input: IssueAccessTokenInput): IssuedAccessToken {
    const pem = this.keyring.keys.get(this.keyring.activeKid);
    if (pem === undefined) throw new Error('chave JWT ativa ausente');
    const service = new JwtService({
      privateKey: pem,
      signOptions: {
        algorithm: 'ES256',
        keyid: this.keyring.activeKid,
        issuer: this.keyring.issuer,
        audience: this.keyring.audience,
        expiresIn: ACCESS_TOKEN_TTL_SECONDS,
        jwtid: input.jti,
      },
    });
    return {
      accessToken: service.sign({
        sub: input.sub,
        role: input.role,
        context: AUTH_CONTEXT,
        mfa: input.mfa,
        aal: deriveAal(input.mfa),
      }),
      expiresIn: ACCESS_TOKEN_TTL_SECONDS,
    };
  }
}
