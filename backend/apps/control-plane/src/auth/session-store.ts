import { ForbiddenException } from '@nestjs/common';
import type { Principal } from './token-verifier';

/**
 * A2/AUTH-08: revogação e MFA explícitos, assíncronos e DB-backed.
 * O estado vive no schema control_plane; restart não perde revogação.
 */
export interface SessionStore {
  isRevoked(sub: string, jti: string | undefined): Promise<boolean>;
  revoke(sub: string, jti: string, motivo?: string): Promise<void>;
  /** Prova de MFA da SESSÃO (família do access `jti`), nunca só fator existente. */
  hasMfa(sub: string, jti?: string): Promise<boolean>;
  isActive(sub: string): Promise<boolean>;
}

export const SESSION_STORE = 'SESSION_STORE';
export const MFA_REQUIRED_ROLES = ['super_admin'] as const;

/** Somente para testes: em produção a fábrica recusa o boot. */
export function createInMemorySessionStore(): SessionStore & { enrollMfa(sub: string): void } {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('store de sessão em memória proibido em produção');
  }
  const revoked = new Set<string>();
  const enrolled = new Set<string>();
  return {
    isRevoked: async (_sub, jti) => (jti ? revoked.has(jti) : false),
    revoke: async (_sub, jti) => {
      revoked.add(jti);
    },
    hasMfa: async (sub) => enrolled.has(sub),
    isActive: async () => true,
    enrollMfa: (sub) => {
      enrolled.add(sub);
    },
  };
}

export interface AssertSessionOptions {
  /** Rotas de bootstrap de MFA/sessão não exigem o segundo fator ainda. */
  requireMfa?: boolean;
}

export async function assertSession(
  principal: Principal,
  sessions: SessionStore,
  options: AssertSessionOptions = {},
): Promise<void> {
  const requireMfa = options.requireMfa ?? true;
  if (await sessions.isRevoked(principal.sub, principal.jti)) {
    throw new ForbiddenException('sessão revogada');
  }
  if (!(await sessions.isActive(principal.sub))) {
    throw new ForbiddenException('sessão inválida');
  }
  if (!requireMfa) return;
  if (principal.mfa === true && !(await sessions.hasMfa(principal.sub, principal.jti))) {
    throw new ForbiddenException('MFA não concluído');
  }
  if (
    (MFA_REQUIRED_ROLES as readonly string[]).includes(principal.role) &&
    !principal.mfa
  ) {
    throw new ForbiddenException('MFA obrigatório para este papel');
  }
}
