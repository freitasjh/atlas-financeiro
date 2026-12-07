import { JwtService } from '@nestjs/jwt';
import { deriveAal, type Aal } from '@security/session-claims';
import {
  AUTH_CONTEXT,
  publicKeyOf,
  type JwtKeyring,
} from './jwt-keyring';

export interface Principal {
  sub: string;
  role: string;
  context: 'cliente' | 'control-plane';
  jti?: string;
  /** Autoridade de MFA (Q-01). */
  mfa: boolean;
  /** Derivado de `mfa`; nunca lido como autoridade do payload. */
  aal: Aal;
}

/** Header `kid` obrigatório: token sem `kid` ou com `kid` desconhecido ⇒ erro genérico. */
export function readKid(token: string): string | undefined {
  const header = token.split('.')[0];
  if (header === undefined || header.length === 0) return undefined;
  try {
    const decoded = JSON.parse(Buffer.from(header, 'base64url').toString('utf8')) as {
      kid?: unknown;
    };
    return typeof decoded.kid === 'string' && decoded.kid.length > 0 ? decoded.kid : undefined;
  } catch {
    return undefined;
  }
}

export function validateJwtKeyring(keyring: JwtKeyring): void {
  if (!keyring.issuer || !keyring.audience) {
    throw new Error('issuer e audience são obrigatórios');
  }
  if (!keyring.keys.has(keyring.activeKid)) {
    throw new Error('chave JWT ativa ausente no mapa');
  }
}

export function verifyToken(token: string, keyring: JwtKeyring): Principal {
  validateJwtKeyring(keyring);
  const kid = readKid(token);
  if (kid === undefined || !keyring.keys.has(kid)) {
    throw new Error('token inválido');
  }

  const service = new JwtService({
    publicKey: publicKeyOf(keyring, kid),
    verifyOptions: {
      algorithms: ['ES256'],
      issuer: keyring.issuer,
      audience: keyring.audience,
      clockTolerance: 0,
    },
  });

  let payload: Record<string, unknown>;
  try {
    payload = service.verify<Record<string, unknown>>(token);
  } catch {
    throw new Error('token inválido');
  }

  if (typeof payload.sub !== 'string' || typeof payload.role !== 'string') {
    throw new Error('claims obrigatórias ausentes');
  }
  // Defesa em profundidade: iss/aud primários já foram checados no verify.
  if (payload.context !== AUTH_CONTEXT) {
    throw new Error('token inválido');
  }

  const mfa = payload.mfa === true;
  return {
    sub: payload.sub,
    role: payload.role,
    context: AUTH_CONTEXT,
    jti: typeof payload.jti === 'string' ? payload.jti : undefined,
    mfa,
    aal: deriveAal(mfa),
  };
}
