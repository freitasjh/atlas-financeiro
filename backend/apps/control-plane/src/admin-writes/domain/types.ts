/**
 * Formas das escritas do domínio (espelho das definições vigentes).
 * Tipos puros: nenhum import de framework, driver ou banco.
 */

export interface SubscriptionOverrideInput {
  readonly plan?: string;
  readonly status?: string;
  readonly reason: string;
}

export interface NormalizedSubscriptionOverrideInput {
  readonly plan: string | undefined;
  readonly status: string | undefined;
  readonly reason: string;
}

export interface SubscriptionOverrideResult {
  readonly outcome: string;
  readonly reason: string | null;
  readonly plan_slug: string | null;
  readonly status: string | null;
  readonly invoice_id: string | null;
}

export interface QuotaOverrideInput {
  readonly resourceType: string;
  readonly reason: string;
}

export interface NormalizedQuotaOverrideInput {
  readonly resourceType: string;
  readonly reason: string;
}

export interface QuotaOverrideResult {
  readonly registered: true;
}
