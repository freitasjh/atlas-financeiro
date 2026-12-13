import type {
  NormalizedQuotaOverrideInput,
  NormalizedSubscriptionOverrideInput,
  QuotaOverrideResult,
  SubscriptionOverrideResult,
} from './types';

/**
 * Port único do módulo: o repositório de escrita SQL transacional
 * (dependência externa substituível). `actor` é sempre o `Principal.sub`
 * já autorizado pelo guard; nunca vem do payload.
 */
export interface AdminWriteRepository {
  overrideSubscription(
    actor: string,
    tenantId: string,
    input: NormalizedSubscriptionOverrideInput,
  ): Promise<SubscriptionOverrideResult>;
  registerQuotaOverride(
    actor: string,
    tenantId: string,
    input: NormalizedQuotaOverrideInput,
  ): Promise<QuotaOverrideResult>;
  cancelInvite(actor: string, targetUserId: string): Promise<boolean>;
  repairOnboarding(actor: string, tenantId: string): Promise<string>;
}
