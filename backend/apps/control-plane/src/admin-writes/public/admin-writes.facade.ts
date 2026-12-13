import type { AdminWritesUseCases } from '../application/admin-writes.usecases';
import type {
  QuotaOverrideInput,
  SubscriptionOverrideInput,
} from '../domain/types';

/**
 * API pública do módulo `admin-writes`: única superfície importável por
 * outros módulos. Nenhum tipo de adapter sai daqui.
 */
export class AdminWritesFacade {
  constructor(private readonly usecases: AdminWritesUseCases) {}

  overrideSubscription(actor: string, tenantId: string, input: SubscriptionOverrideInput) {
    return this.usecases.overrideSubscription(actor, tenantId, input);
  }

  registerQuotaOverride(actor: string, tenantId: string, input: QuotaOverrideInput) {
    return this.usecases.registerQuotaOverride(actor, tenantId, input);
  }

  cancelInvite(actor: string, targetUserId: string) {
    return this.usecases.cancelInvite(actor, targetUserId);
  }

  repairOnboarding(actor: string, tenantId: string) {
    return this.usecases.repairOnboarding(actor, tenantId);
  }
}
