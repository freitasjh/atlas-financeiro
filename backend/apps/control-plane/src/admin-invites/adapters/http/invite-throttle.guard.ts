import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { rateLimited } from '../../domain/errors';

type ThrottledRequest = {
  headers: Record<string, string | string[] | undefined>;
};

export function inviteIpOf(request: ThrottledRequest): string {
  const forwarded = request.headers['x-forwarded-for'];
  const first = Array.isArray(forwarded) ? forwarded[0] : forwarded?.split(',')[0]?.trim();
  if (first) return first;
  const realIp = request.headers['x-real-ip'];
  const real = Array.isArray(realIp) ? realIp[0] : realIp;
  return real?.trim() ? real.trim() : 'unknown';
}

/**
 * Throttle pré-auth do convite: 10 POSTs/min/IP em memória do processo,
 * antes de qualquer guard de sessão (paridade com a borda; spike S-I3).
 * Aplicado só ao POST no controller — DELETE nunca passa por aqui.
 */
@Injectable()
export class InviteThrottleGuard implements CanActivate {
  private readonly hits = new Map<string, number[]>();

  private readonly now: () => number = Date.now;
  private readonly windowMs = 60_000;
  private readonly maxPerIp = 10;

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<ThrottledRequest>();
    const key = inviteIpOf(request);
    const current = this.now();
    const recent = (this.hits.get(key) ?? []).filter((time) => time > current - this.windowMs);
    if (recent.length >= this.maxPerIp) {
      const retryAfter = Math.max(1, Math.ceil((recent[0] + this.windowMs - current) / 1000));
      throw rateLimited(retryAfter);
    }
    recent.push(current);
    this.hits.set(key, recent);
    return true;
  }
}
