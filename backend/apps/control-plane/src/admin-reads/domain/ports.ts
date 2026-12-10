import type {
  AdminAuditRow,
  AdminMemberRow,
  AdminMrrSummary,
  AdminPendingInviteRow,
  AdminTenantBilling,
  AdminTenantListRow,
  AdminTenantOnboardingRow,
  AdminTenantRow,
  AdminTenantSwitchRow,
  AdminTenantUsageRow,
  AdminUsageSeriesRow,
  NormalizedCountTenantsInput,
  NormalizedListAuditPageInput,
  NormalizedListPendingInvitesInput,
  NormalizedListTenantsInput,
  NormalizedListTenantSwitchesInput,
  NormalizedMrrSummaryInput,
  NormalizedUsageSeriesInput,
} from './types';

/**
 * Port único do módulo: o repositório de leitura SQL (dependência externa
 * substituível). `actor` é sempre o `Principal.sub` já autorizado pelo
 * guard; nunca vem do payload.
 */
export interface AdminReadRepository {
  listTenants(actor: string, input: NormalizedListTenantsInput): Promise<AdminTenantListRow[]>;
  countTenants(actor: string, input: NormalizedCountTenantsInput): Promise<number>;
  getTenant(actor: string, tenantId: string): Promise<AdminTenantRow[]>;
  listMembers(actor: string, tenantId: string): Promise<AdminMemberRow[]>;
  listAuditPage(actor: string, input: NormalizedListAuditPageInput): Promise<AdminAuditRow[]>;
  getTenantBilling(actor: string, tenantId: string): Promise<AdminTenantBilling>;
  getTenantUsage(actor: string, tenantId: string): Promise<AdminTenantUsageRow[]>;
  listTenantSwitches(actor: string, input: NormalizedListTenantSwitchesInput): Promise<AdminTenantSwitchRow[]>;
  usageSeries(actor: string, input: NormalizedUsageSeriesInput): Promise<AdminUsageSeriesRow[]>;
  mrrSummary(actor: string, input: NormalizedMrrSummaryInput): Promise<AdminMrrSummary>;
  listPendingInvites(actor: string, input: NormalizedListPendingInvitesInput): Promise<AdminPendingInviteRow[]>;
  tenantOnboardingState(actor: string, tenantId: string): Promise<AdminTenantOnboardingRow[]>;
  inviteQuota(actor: string): Promise<number>;
}
