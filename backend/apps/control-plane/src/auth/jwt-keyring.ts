import { createPrivateKey, createPublicKey } from 'node:crypto';
import { ConfigService } from '@nestjs/config';

export const AUTH_CONTEXT = 'control-plane' as const;
export const JWT_ALGORITHM = 'ES256' as const;
export const JWT_KEYRING = 'JWT_KEYRING';
/** Access de vida curta (SPEC RF-04/RF-06); o refresh não é JWT. */
export const ACCESS_TOKEN_TTL_SECONDS = 900;
/** Sobreposição mínima de chaves na rotação: TTL do access + margem de relógio. */
export const KEY_OVERLAP_MARGIN_SECONDS = 60;
export const KEY_OVERLAP_MIN_SECONDS = ACCESS_TOKEN_TTL_SECONDS + KEY_OVERLAP_MARGIN_SECONDS;

/**
 * Mapa `kid→PEM` (D-05). `CONTROL_PLANE_JWT_KEYS` (JSON) + `..._ACTIVE_KID`
 * são a forma final; `CONTROL_PLANE_JWT_SECRET` é o nome legado aceito só
 * como mapa de 1 chave (`legacy`). Nenhum PEM é versionado.
 */
export interface JwtKeyring {
  readonly algorithm: typeof JWT_ALGORITHM;
  readonly issuer: string;
  readonly audience: string;
  readonly context: typeof AUTH_CONTEXT;
  readonly keys: ReadonlyMap<string, string>;
  readonly activeKid: string;
}

function normalizePem(value: string): string {
  return value.replace(/\\n/g, '\n');
}

function assertPrivateKey(pem: string): void {
  try {
    createPrivateKey(pem);
  } catch {
    throw new Error('chave JWT inválida');
  }
}

export function buildJwtKeyring(config: ConfigService): JwtKeyring {
  const issuer = config.getOrThrow<string>('CONTROL_PLANE_JWT_ISSUER');
  const audience = config.getOrThrow<string>('CONTROL_PLANE_JWT_AUDIENCE');
  const keysRaw = config.get<string>('CONTROL_PLANE_JWT_KEYS');
  const activeKid = config.get<string>('CONTROL_PLANE_JWT_ACTIVE_KID');

  if (keysRaw !== undefined && keysRaw.length > 0) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(keysRaw);
    } catch {
      throw new Error('mapa de chaves JWT inválido');
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new Error('mapa de chaves JWT inválido');
    }
    const record = parsed as Record<string, unknown>;
    if (activeKid === undefined || typeof record[activeKid] !== 'string') {
      throw new Error('chave JWT ativa ausente no mapa');
    }
    const keys = new Map<string, string>();
    for (const [kid, value] of Object.entries(record)) {
      if (typeof value !== 'string' || value.length === 0) {
        throw new Error('chave JWT inválida');
      }
      const pem = normalizePem(value);
      assertPrivateKey(pem);
      keys.set(kid, pem);
    }
    return { algorithm: JWT_ALGORITHM, issuer, audience, context: AUTH_CONTEXT, keys, activeKid };
  }

  const legacy = config.get<string>('CONTROL_PLANE_JWT_SECRET');
  if (legacy === undefined || legacy.length === 0) {
    throw new Error('chave JWT ausente');
  }
  const pem = normalizePem(legacy);
  assertPrivateKey(pem);
  return {
    algorithm: JWT_ALGORITHM,
    issuer,
    audience,
    context: AUTH_CONTEXT,
    keys: new Map([['legacy', pem]]),
    activeKid: 'legacy',
  };
}

export function publicKeyOf(keyring: JwtKeyring, kid: string): string {
  const pem = keyring.keys.get(kid);
  if (pem === undefined) throw new Error('token inválido');
  return createPublicKey(pem).export({ type: 'spki', format: 'pem' }).toString();
}

/** Primeiro instante seguro para retirar uma chave antiga do mapa. */
export function earliestKeyRetirement(activatedAt: Date): Date {
  return new Date(activatedAt.getTime() + KEY_OVERLAP_MIN_SECONDS * 1000);
}
