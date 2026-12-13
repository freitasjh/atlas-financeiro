import { AdminReadError } from '../domain/errors';
import type { AdminReadRepository } from '../domain/ports';
import {
  normalizeCountTenants,
  normalizeListAuditPage,
  normalizeListPendingInvites,
  normalizeListTenants,
  normalizeListTenantSwitches,
  resolveMrrCompetencia,
  resolveUsageSeriesWindow,
} from '../domain/policy';
import type {
  CountTenantsInput,
  ListAuditPageInput,
  ListPendingInvitesInput,
  ListTenantsInput,
  ListTenantSwitchesInput,
  MrrSummaryInput,
  UsageSeriesInput,
} from '../domain/types';

/**
 * Casos de uso finos das 13 leituras: normalizam parâmetros (clamp,
 * whitelist, janela) e delegam ao port. Autorização já foi decidida no
 * guard; aqui o ator só é repassado ao repositório.
 */
export class AdminReadsUseCases {
  constructor(private readonly reads: AdminReadRepository) {}

  async listTenants(actor: string, input: ListTenantsInput) {
    return this.reads.listTenants(actor, normalizeListTenants(input));
  }

  async countTenants(actor: string, input: CountTenantsInput) {
    return this.reads.countTenants(actor, normalizeCountTenants(input));
  }

  async getTenant(actor: string, tenantId: string) {
    return this.reads.getTenant(actor, tenantId);
  }

  async listMembers(actor: string, tenantId: string) {
    return this.reads.listMembers(actor, tenantId);
  }

  async listAuditPage(actor: string, input: ListAuditPageInput) {
    return this.reads.listAuditPage(actor, normalizeListAuditPage(input));
  }

  async tenantBilling(actor: string, tenantId: string) {
    return this.reads.getTenantBilling(actor, tenantId);
  }

  async tenantUsage(actor: string, tenantId: string) {
    if (!tenantId) throw new AdminReadError('usage-tenant-required', 400, 'tenantId');
    return this.reads.getTenantUsage(actor, tenantId);
  }

  async listTenantSwitches(actor: string, input: ListTenantSwitchesInput) {
    return this.reads.listTenantSwitches(actor, normalizeListTenantSwitches(input));
  }

  async usageSeries(actor: string, input: UsageSeriesInput, now: Date = new Date()) {
    return this.reads.usageSeries(actor, resolveUsageSeriesWindow(input, now));
  }

  async mrrSummary(actor: string, input: MrrSummaryInput, now: Date = new Date()) {
    return this.reads.mrrSummary(actor, resolveMrrCompetencia(input, now));
  }

  async listPendingInvites(actor: string, input: ListPendingInvitesInput) {
    return this.reads.listPendingInvites(actor, normalizeListPendingInvites(input));
  }

  async tenantOnboardingState(actor: string, tenantId: string) {
    return this.reads.tenantOnboardingState(actor, tenantId);
  }

  async inviteQuota(actor: string) {
    return this.reads.inviteQuota(actor);
  }
}
