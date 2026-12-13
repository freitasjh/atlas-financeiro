/**
 * Formas de leitura do domínio (espelho das definições SQL vigentes).
 * Tipos puros: nenhum import de framework, driver ou banco.
 */

export interface AdminTenantListRow {
  readonly id: string;
  readonly kind: string;
  readonly cpf: string | null;
  readonly cnpj: string | null;
  readonly razao_social: string;
  readonly nome_fantasia: string | null;
  readonly plan_id: string;
  readonly subscription_status: string;
  readonly created_at: string;
  readonly owner_user_id: string;
}

export interface AdminTenantRow {
  readonly id: string;
  readonly kind: string;
  readonly document: string | null;
  readonly razao_social: string;
  readonly nome_fantasia: string | null;
  readonly plan_id: string;
  readonly subscription_status: string;
  readonly created_at: string;
}

export interface AdminMemberRow {
  readonly user_id: string;
  readonly role: string;
  readonly created_at: string;
}

export interface AdminAuditRow {
  readonly id: string;
  readonly actor_id: string | null;
  readonly target_id: string | null;
  readonly tenant_id: string | null;
  readonly action: string;
  readonly from_value: string | null;
  readonly to_value: string | null;
  readonly reason: string | null;
  readonly at: string;
}

export interface AdminTenantBillingSubscription {
  readonly plan_slug: string;
  readonly status: string;
  readonly trial_ends_at: string | null;
  readonly billing_day: number | null;
  readonly period_start: string | null;
  readonly period_end: string | null;
  readonly past_due_since: string | null;
  readonly pending_plan_slug: string | null;
  readonly pending_plan_at: string | null;
  readonly cancel_at_period_end: boolean | null;
  readonly created_at: string;
  readonly updated_at: string;
}

export interface AdminTenantBillingInvoice {
  readonly id: string;
  readonly competencia: string;
  readonly period_start: string | null;
  readonly period_end: string | null;
  readonly due_date: string | null;
  readonly amount_cents: number;
  readonly status: string;
  readonly paid_at: string | null;
  readonly created_at: string;
}

export interface AdminTenantBilling {
  readonly subscription: AdminTenantBillingSubscription | null;
  readonly invoices: { readonly items: readonly AdminTenantBillingInvoice[]; readonly total: number };
  readonly usage: null;
}

export interface AdminTenantUsageRow {
  readonly resource: string;
  readonly used: number;
  readonly limit_max: number | null;
}

export interface AdminTenantSwitchRow {
  readonly actor_id: string | null;
  readonly from_tenant_id: string | null;
  readonly to_tenant_id: string | null;
  readonly switched_at: string;
  readonly source: string;
}

export interface AdminUsageSeriesRow {
  readonly competencia: string;
  readonly tenant_id: string;
  readonly events: number;
}

export interface AdminMrrSummary {
  readonly competencia: string;
  readonly mrr_cents: number;
  readonly active_count: number;
  readonly past_due_count: number;
  readonly overdue_cents: number;
  readonly overdue_count: number;
}

export interface AdminPendingInviteRow {
  readonly invited_user_id: string;
  readonly requested_at: string;
  readonly age_hours: number;
  readonly state: string;
}

export interface AdminTenantOnboardingRow {
  readonly tenant_id: string;
  readonly state: string;
  readonly missing: readonly string[] | null;
}

export interface AdminInviteQuotaInput {
  readonly actor?: never;
}

export interface ListTenantsInput {
  readonly search?: string;
  readonly status?: string;
  readonly sort?: string;
  readonly dir?: string;
  readonly limit?: number;
  readonly offset?: number;
}

export interface CountTenantsInput {
  readonly search?: string;
  readonly status?: string;
}

export interface ListAuditPageInput {
  readonly tenant?: string;
  readonly action?: string;
  readonly limit?: number;
  readonly offset?: number;
}

export interface ListTenantSwitchesInput {
  readonly tenant?: string;
  readonly limit?: number;
  readonly offset?: number;
}

export interface UsageSeriesInput {
  readonly from?: string;
  readonly to?: string;
  readonly tenant?: string;
}

export interface MrrSummaryInput {
  readonly competencia?: string;
}

export interface ListPendingInvitesInput {
  readonly limit?: number;
  readonly offset?: number;
}

export interface NormalizedListTenantsInput {
  readonly search: string | undefined;
  readonly status: string | undefined;
  readonly sort: string;
  readonly dir: string;
  readonly limit: number;
  readonly offset: number;
}

export interface NormalizedCountTenantsInput {
  readonly search: string | undefined;
  readonly status: string | undefined;
}

export interface NormalizedListAuditPageInput {
  readonly tenant: string | undefined;
  readonly action: string | undefined;
  readonly limit: number;
  readonly offset: number;
}

export interface NormalizedListTenantSwitchesInput {
  readonly tenant: string | undefined;
  readonly limit: number;
  readonly offset: number;
}

export interface NormalizedUsageSeriesInput {
  readonly from: string;
  readonly to: string;
  readonly tenant: string | undefined;
}

export interface NormalizedMrrSummaryInput {
  readonly competencia: string;
}

export interface NormalizedListPendingInvitesInput {
  readonly limit: number;
  readonly offset: number;
}
