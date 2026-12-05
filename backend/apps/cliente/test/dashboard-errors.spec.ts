import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import {
  DashboardService,
  DASHBOARD_KPIS_UNAVAILABLE,
} from '../src/dashboard/dashboard.service';

/** RF-09/NFR-01 — 503 fail-closed e K5 fora da faixa segura falha alto. */
describe('dashboard — erros sem PII e cêntimos seguros', () => {
  it('whenReadFails_then503UsesFixedLabelWithoutRawCause', async () => {
    const db = {
      transaction: async () => {
        throw new Error('sql com segredo interno');
      },
    };
    const service = new DashboardService(db as never);

    const error = await service.getKpis(randomUUID()).catch((value: unknown) => value);
    expect(error).toBeInstanceOf(ServiceUnavailableException);
    expect((error as Error).message).toBe(DASHBOARD_KPIS_UNAVAILABLE);
    expect((error as Error).message).not.toContain('segredo');
  });

  it('whenOwnerIsNotUuid_then404IsPreservedBeforeAnyRead', async () => {
    const db = {
      transaction: async () => {
        throw new Error('não deveria ler');
      },
    };
    const service = new DashboardService(db as never);

    const error = await service.getKpis('usuario-sem-uuid').catch((value: unknown) => value);
    expect(error).toBeInstanceOf(NotFoundException);
    expect((error as Error).message).toBe(DASHBOARD_KPIS_UNAVAILABLE);
  });

  it('whenK5ExceedsSafeInteger_thenItFailsHighWithoutRounding', () => {
    const service = new DashboardService({} as never);
    expect(() =>
      service.projectedBalanceCents(Number.MAX_SAFE_INTEGER, {
        income: Number.MAX_SAFE_INTEGER,
        expense: 0,
      }),
    ).toThrow(/inteira segura/);
  });
});
