import { createHash, randomBytes } from 'node:crypto';

/**
 * Primitivas puras do refresh opaco (Q-02): geração CSPRNG, hash SHA-256 e a
 * decisão de transição. A persistência/SQL fica em cada app porque as tabelas
 * e roles são diferentes.
 */
export type RefreshFailureReason = 'invalid' | 'expired' | 'reuse' | 'family-revoked';

export type RefreshTransition = 'rotate' | RefreshFailureReason;

export interface RefreshState {
  readonly found: boolean;
  readonly estado?: 'ativo' | 'usado' | 'revogado' | string;
  readonly expired?: boolean;
}

/** Decisão pura portada de `refresh-service.ts:74-95` (sem I/O). */
export function decideRefreshTransition(state: RefreshState): RefreshTransition {
  if (!state.found) return 'invalid';
  if (state.estado === 'usado') return 'reuse';
  if (state.estado === 'revogado') return 'family-revoked';
  if (state.expired === true) return 'expired';
  if (state.estado !== 'ativo') return 'invalid';
  return 'rotate';
}

/** Opaco de 32 bytes base64url; nunca JWT. */
export function generateOpaqueRefresh(): string {
  return randomBytes(32).toString('base64url');
}

/** Único formato aceito no DB: SHA-256 hex do opaco. */
export function hashRefreshToken(opaque: string): string {
  return createHash('sha256').update(opaque).digest('hex');
}
