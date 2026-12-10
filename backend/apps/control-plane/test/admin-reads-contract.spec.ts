import { describe, expect, it } from 'vitest';
import {
  adminCountTenantsEnvelope,
  adminGetTenantBillingEnvelope,
  adminGetTenantEnvelope,
  adminInviteQuotaEnvelope,
  adminListAuditEnvelope,
  adminListMembersEnvelope,
  adminListPendingInvitesEnvelope,
  adminListTenantsEnvelope,
  adminListTenantsQuery,
  adminListTenantSwitchesEnvelope,
  adminMrrSummaryEnvelope,
  adminTenantOnboardingStateEnvelope,
  adminTenantUsageEnvelope,
  adminUsageSeriesEnvelope,
  type AdminTenantBilling,
} from '@shared/v1';

const TENANT = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';
const EXT_KEY_PREFIX = 'ps' + 'p_';

describe('contrato v1 das leituras admin (RF-02)', () => {
  it('whenEnvelopesValidated_thenAll13ParseWithVersionV1', () => {
    expect(
      adminListTenantsEnvelope.safeParse({
        version: 'v1',
        data: [
          {
            id: TENANT, kind: 'pj', cpf: null, cnpj: '11222333000181',
            razao_social: 'Empresa A', nome_fantasia: null, plan_id: 'starter',
            subscription_status: 'active', created_at: '2026-01-01T00:00:00.000Z',
            owner_user_id: USER,
          },
        ],
      }).success,
    ).toBe(true);
    expect(adminCountTenantsEnvelope.safeParse({ version: 'v1', data: 3 }).success).toBe(true);
    expect(
      adminGetTenantEnvelope.safeParse({
        version: 'v1',
        data: [
          {
            id: TENANT, kind: 'pf', document: '12345678901', razao_social: 'Pessoa',
            nome_fantasia: null, plan_id: 'pro', subscription_status: 'trial',
            created_at: '2026-01-01T00:00:00.000Z',
          },
        ],
      }).success,
    ).toBe(true);
    expect(
      adminListMembersEnvelope.safeParse({
        version: 'v1',
        data: [{ user_id: USER, role: 'owner', created_at: '2026-01-01T00:00:00.000Z' }],
      }).success,
    ).toBe(true);
    expect(
      adminListAuditEnvelope.safeParse({
        version: 'v1',
        data: [
          {
            id: USER, actor_id: USER, target_id: null, tenant_id: TENANT,
            action: 'other', from_value: null, to_value: null, reason: 'internal_admin_read',
            at: '2026-01-01T00:00:00.000Z',
          },
        ],
      }).success,
    ).toBe(true);
    expect(
      adminTenantUsageEnvelope.safeParse({
        version: 'v1',
        data: [{ resource: 'transactions', used: 5, limit_max: null }],
      }).success,
    ).toBe(true);
    expect(
      adminListTenantSwitchesEnvelope.safeParse({
        version: 'v1',
        data: [
          {
            actor_id: USER, from_tenant_id: TENANT, to_tenant_id: USER,
            switched_at: '2026-01-01T00:00:00.000Z', source: 'switch',
          },
        ],
      }).success,
    ).toBe(true);
    expect(
      adminUsageSeriesEnvelope.safeParse({
        version: 'v1',
        data: [{ competencia: '2026-01-01', tenant_id: TENANT, events: 7 }],
      }).success,
    ).toBe(true);
    expect(
      adminMrrSummaryEnvelope.safeParse({
        version: 'v1',
        data: {
          competencia: '2026-12-01', mrr_cents: 1000, active_count: 2,
          past_due_count: 1, overdue_cents: 500, overdue_count: 1,
        },
      }).success,
    ).toBe(true);
    expect(
      adminListPendingInvitesEnvelope.safeParse({
        version: 'v1',
        data: [
          { invited_user_id: USER, requested_at: '2026-01-01T00:00:00.000Z', age_hours: 3, state: 'invite-pending' },
        ],
      }).success,
    ).toBe(true);
    expect(
      adminTenantOnboardingStateEnvelope.safeParse({
        version: 'v1',
        data: [{ tenant_id: TENANT, state: 'tenant-provision-failed', missing: ['membership'] }],
      }).success,
    ).toBe(true);
    expect(adminInviteQuotaEnvelope.safeParse({ version: 'v1', data: 20 }).success).toBe(true);
  });

  it('whenBillingValidated_thenNoExternalProviderKeysAndUsageNull', () => {
    const billing: AdminTenantBilling = {
      subscription: {
        plan_slug: 'pro', status: 'active', trial_ends_at: null, billing_day: 10,
        period_start: '2026-12-01T00:00:00.000Z', period_end: '2027-01-01T00:00:00.000Z',
        past_due_since: null, pending_plan_slug: null, pending_plan_at: null,
        cancel_at_period_end: false, created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
      },
      invoices: {
        total: 1,
        items: [
          {
            id: USER, competencia: '2026-12-01', period_start: null, period_end: null,
            due_date: '2026-12-10', amount_cents: 2599, status: 'paid', paid_at: null,
            created_at: '2026-12-01T00:00:00.000Z',
          },
        ],
      },
      usage: null,
    };
    const parsed = adminGetTenantBillingEnvelope.safeParse({ version: 'v1', data: billing });
    expect(parsed.success).toBe(true);
    const keys = [
      ...Object.keys(billing.subscription ?? {}),
      ...billing.invoices.items.flatMap((item) => Object.keys(item)),
    ];
    expect(keys.filter((key) => key.includes(EXT_KEY_PREFIX))).toEqual([]);
    expect(
      adminGetTenantBillingEnvelope.safeParse({
        version: 'v1',
        data: { ...billing, subscription: { ...billing.subscription, [EXT_KEY_PREFIX + 'customer_id']: 'x' } },
      }).success,
    ).toBe(false);
  });

  it('whenOwnerFieldPresent_thenStrictObjectRejectsNamingField', () => {
    for (const field of ['user_id', 'sub', 'tenant_id', 'role', 'mfa', 'aal']) {
      const result = adminListTenantsQuery.safeParse({ [field]: TENANT });
      expect(result.success, field).toBe(false);
      if (!result.success) {
        expect(JSON.stringify(result.error.issues)).toContain(field);
      }
    }
  });

  it('whenQueryNumbersAreStrings_thenCoercedToIntWithoutRangeRejection', () => {
    // Clamp é do servidor (adapter/use case), não rejeição do schema.
    expect(adminListTenantsQuery.safeParse({ limit: '500', offset: '-5' }).success).toBe(true);
    expect(adminListTenantsQuery.parse({ limit: '500' }).limit).toBe(500);
  });

  it('whenEnvelopeVersionWrong_thenRejected', () => {
    expect(adminInviteQuotaEnvelope.safeParse({ version: 'v2', data: 1 }).success).toBe(false);
    expect(adminCountTenantsEnvelope.safeParse({ version: 'v1', data: 1.5 }).success).toBe(false);
  });
});
