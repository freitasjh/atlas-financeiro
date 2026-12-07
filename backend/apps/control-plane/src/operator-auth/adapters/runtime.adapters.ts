import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AuthTtlConfig, Clock, LoginThrottlePort } from '../domain/ports';

@Injectable()
export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }
}

/**
 * TTLs configuráveis (SPEC §5.2: nada fixado). Defaults são provisórios e
 * declarados: 1 h de refresh é o precedente do app cliente; 5 min de challenge
 * é curto por desenho até decisão humana. `shortcut: TTLs sem decisão humana,
 * trocar quando D-08/ops fixar os valores`.
 */
export function buildAuthTtlConfig(config: ConfigService): AuthTtlConfig {
  const read = (name: string, fallback: number): number => {
    const raw = config.get<string>(name);
    if (raw === undefined || raw.length === 0) return fallback;
    const value = Number(raw);
    if (!Number.isInteger(value) || value <= 0) throw new Error(`${name} inválido`);
    return value;
  };
  return {
    refreshTtlSeconds: read('CONTROL_PLANE_REFRESH_TTL_SECONDS', 3600),
    mfaChallengeTtlSeconds: read('CONTROL_PLANE_MFA_CHALLENGE_TTL_SECONDS', 300),
  };
}

export class ThrottledError extends Error {
  readonly status = 429 as const;
  constructor(readonly retryAfterSeconds: number) {
    super('login limitado');
    this.name = 'ThrottledError';
  }
}

/**
 * Mesmo padrão do app cliente (AUTH-06), limite de requisição em memória do
 * processo: 5 por IP/60 s e no máximo 2 derivações concorrentes. Não é store
 * de sessão.
 */
export class LoginThrottle implements LoginThrottlePort {
  private readonly requests = new Map<string, number[]>();
  private active = 0;

  constructor(
    private readonly now: () => number = Date.now,
    private readonly windowMs = 60_000,
    private readonly maxPerIp = 5,
    private readonly maxConcurrent = 2,
  ) {}

  async withTicket<T>(ip: string, work: () => Promise<T>): Promise<T> {
    const current = this.now();
    const recent = (this.requests.get(ip) ?? []).filter((time) => time > current - this.windowMs);
    if (recent.length === 0) this.requests.delete(ip);
    else this.requests.set(ip, recent);
    if (recent.length >= this.maxPerIp || this.active >= this.maxConcurrent) {
      const oldest = recent[0];
      const retryAfter = oldest === undefined
        ? 1
        : Math.max(1, Math.ceil((oldest + this.windowMs - current) / 1000));
      throw new ThrottledError(retryAfter);
    }
    recent.push(current);
    this.requests.set(ip, recent);
    this.active += 1;
    try {
      return await work();
    } finally {
      this.active -= 1;
    }
  }
}
