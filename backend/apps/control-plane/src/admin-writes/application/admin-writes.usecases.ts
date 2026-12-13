import { AdminWriteError } from '../domain/errors';
import type { AdminWriteRepository } from '../domain/ports';
import {
  normalizeQuotaOverride,
  normalizeSubscriptionOverride,
} from '../domain/policy';
import type {
  QuotaOverrideInput,
  SubscriptionOverrideInput,
} from '../domain/types';

/**
 * Casos de uso finos das 4 escritas: normalizam parâmetros (btrim, mínimos,
 * whitelists) e delegam ao port. Autorização já foi decidida no guard;
 * erro cru inesperado do adapter vira o 500 nomeado do módulo (nunca vaza).
 */
export class AdminWritesUseCases {
  constructor(private readonly writes: AdminWriteRepository) {}

  private async guard<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof AdminWriteError) throw error;
      throw new AdminWriteError('admin-write-failed', 500);
    }
  }

  async overrideSubscription(actor: string, tenantId: string, input: SubscriptionOverrideInput) {
    return this.guard(() =>
      this.writes.overrideSubscription(actor, tenantId, normalizeSubscriptionOverride(input)),
    );
  }

  async registerQuotaOverride(actor: string, tenantId: string, input: QuotaOverrideInput) {
    return this.guard(() =>
      this.writes.registerQuotaOverride(actor, tenantId, normalizeQuotaOverride(input)),
    );
  }

  async cancelInvite(actor: string, targetUserId: string) {
    return this.guard(() => this.writes.cancelInvite(actor, targetUserId));
  }

  async repairOnboarding(actor: string, tenantId: string) {
    return this.guard(() => this.writes.repairOnboarding(actor, tenantId));
  }
}
