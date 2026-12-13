import { AdminWriteError } from './errors';
import type {
  NormalizedQuotaOverrideInput,
  NormalizedSubscriptionOverrideInput,
  QuotaOverrideInput,
  SubscriptionOverrideInput,
} from './types';

/**
 * Paridade literal das validações sintáticas (RESEARCH §3): `btrim` e
 * mínimos/whitelists com o rótulo vigente. Funções puras, sem I/O.
 * Validações que dependem de linha (plano existe, matriz, free) vivem no
 * adapter, na mesma ordem do corpo vigente.
 */

const SUBSCRIPTION_STATUSES = ['trial', 'active', 'past_due', 'canceled'] as const;
const QUOTA_RESOURCES = ['transactions', 'accounts', 'credit_cards', 'budgets'] as const;

function trimmed(value: string | undefined): string {
  return (value ?? '').trim();
}

export function normalizeSubscriptionOverride(
  input: SubscriptionOverrideInput,
): NormalizedSubscriptionOverrideInput {
  const reason = trimmed(input.reason);
  if (reason.length < 3) {
    throw new AdminWriteError('tenant-reason-invalid', 400);
  }
  const plan = trimmed(input.plan) || undefined;
  const status = trimmed(input.status) || undefined;
  if (status !== undefined && !(SUBSCRIPTION_STATUSES as readonly string[]).includes(status)) {
    throw new AdminWriteError('tenant-status-invalid', 400);
  }
  return { plan, status, reason };
}

export function normalizeQuotaOverride(input: QuotaOverrideInput): NormalizedQuotaOverrideInput {
  const resourceType = trimmed(input.resourceType);
  if (!(QUOTA_RESOURCES as readonly string[]).includes(resourceType)) {
    throw new AdminWriteError('override-resource-invalid', 400);
  }
  const reason = trimmed(input.reason);
  if (reason.length < 10) {
    throw new AdminWriteError('override-reason-too-short', 400);
  }
  return { resourceType, reason };
}

/** Motivo da trilha explícita do override: espaços colapsados, corte em 200. */
export function subscriptionAuditReason(reason: string): string {
  return `subscription_override:${reason.replace(/\s+/g, ' ').slice(0, 200)}`;
}
