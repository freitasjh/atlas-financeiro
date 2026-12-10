import type { AdminReadsUseCases } from '../application/admin-reads.usecases';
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
 * API pública do módulo `admin-reads`: única superfície importável por
 * outros módulos. Nenhum tipo de adapter sai daqui.
 */
export class AdminReadsFacade {
  constructor(private readonly usecases: AdminReadsUseCases) {}

  listTenants(actor: string, input: ListTenantsInput) {
    return this.usecases.listTenants(actor, input);
  }

  countTenants(actor: string, input: CountTenantsInput) {
    return this.usecases.countTenants(actor, input);
  }

  getTenant(actor: string, tenantId: string) {
    return this.usecases.getTenant(actor, tenantId);
  }

  listMembers(actor: string, tenantId: string) {
    return this.usecases.listMembers(actor, tenantId);
  }

  listAuditPage(actor: string, input: ListAuditPageInput) {
    return this.usecases.listAuditPage(actor, input);
  }

  tenantBilling(actor: string, tenantId: string) {
    return this.usecases.tenantBilling(actor, tenantId);
  }

  tenantUsage(actor: string, tenantId: string) {
    return this.usecases.tenantUsage(actor, tenantId);
  }

  listTenantSwitches(actor: string, input: ListTenantSwitchesInput) {
    return this.usecases.listTenantSwitches(actor, input);
  }

  usageSeries(actor: string, input: UsageSeriesInput, now?: Date) {
    return this.usecases.usageSeries(actor, input, now);
  }

  mrrSummary(actor: string, input: MrrSummaryInput, now?: Date) {
    return this.usecases.mrrSummary(actor, input, now);
  }

  listPendingInvites(actor: string, input: ListPendingInvitesInput) {
    return this.usecases.listPendingInvites(actor, input);
  }

  tenantOnboardingState(actor: string, tenantId: string) {
    return this.usecases.tenantOnboardingState(actor, tenantId);
  }

  inviteQuota(actor: string) {
    return this.usecases.inviteQuota(actor);
  }
}
