import { describe, expect, it } from 'vitest';
import { LoginThrottle, ThrottledError } from '../src/operator-auth/adapters/runtime.adapters';
import { OperatorAuthFacade } from '../src/operator-auth/public/operator-auth.facade';

describe('throttle do verify MFA (RF-05/NFR-01)', () => {
  it('whenLimitReached_thenNextTicketIs429', async () => {
    const throttle = new LoginThrottle(() => 1_000, 60_000, 5, 10);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await expect(throttle.withTicket('mfa:u-1:ip', async () => attempt)).resolves.toBe(attempt);
    }
    await expect(
      throttle.withTicket('mfa:u-1:ip', async () => 'extra'),
    ).rejects.toBeInstanceOf(ThrottledError);
    // Outra chave (outro operador/IP) não é afetada pelo limite alheio.
    await expect(throttle.withTicket('mfa:u-2:ip', async () => 'ok')).resolves.toBe('ok');
  });

  it('whenVerifyCalledThroughFacade_thenThrottleAppliesBySubAndIp', async () => {
    const verified: string[] = [];
    const facade = new OperatorAuthFacade({
      throttle: new LoginThrottle(() => 1_000, 60_000, 5, 10),
      verify: {
        execute: async (input: { sub: string; code: string }) => {
          verified.push(`${input.sub}:${input.code}`);
          return { verified: true, aal: 'aal2' as const };
        },
      },
    } as never);

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await facade.verify({
        sub: 'u-1',
        factorId: 'f',
        challengeId: 'c',
        code: String(attempt),
        ip: '127.0.0.1',
      });
    }
    await expect(
      facade.verify({ sub: 'u-1', factorId: 'f', challengeId: 'c', code: '6', ip: '127.0.0.1' }),
    ).rejects.toBeInstanceOf(ThrottledError);
    expect(verified).toHaveLength(5);
  });
});
