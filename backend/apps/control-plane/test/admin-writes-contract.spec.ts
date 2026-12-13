import { describe, expect, it } from 'vitest';
import {
  adminInviteCancellationEnvelope,
  adminInviteCancellationRequest,
  adminOnboardingRepairEnvelope,
  adminOnboardingRepairRequest,
  adminQuotaOverrideEnvelope,
  adminQuotaOverrideRequest,
  adminSubscriptionOverrideEnvelope,
  adminSubscriptionOverrideRequest,
} from '@shared/v1';

const TENANT = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';

describe('contrato v1 das escritas admin (RF-04)', () => {
  it('whenFourRequestsValidated_thenParseUnderStrictObject', () => {
    expect(
      adminSubscriptionOverrideRequest.safeParse({ plan: 'pro', status: 'active', reason: 'motivo valido' }).success,
    ).toBe(true);
    expect(adminSubscriptionOverrideRequest.safeParse({ reason: 'motivo valido' }).success).toBe(true);
    expect(
      adminQuotaOverrideRequest.safeParse({ resourceType: 'transactions', reason: 'motivo longo valido' }).success,
    ).toBe(true);
    expect(adminInviteCancellationRequest.safeParse({ targetUserId: USER }).success).toBe(true);
    expect(adminOnboardingRepairRequest.safeParse({}).success).toBe(true);
  });

  it('whenEnvelopesValidated_thenRejectedIsDataAndLegacyShapesParse', () => {
    expect(
      adminSubscriptionOverrideEnvelope.safeParse({
        version: 'v1',
        data: { outcome: 'rejected', reason: 'subscription-transition-invalid', plan_slug: null, status: null, invoice_id: null },
      }).success,
    ).toBe(true);
    expect(
      adminSubscriptionOverrideEnvelope.safeParse({
        version: 'v1',
        data: { outcome: 'applied', reason: null, plan_slug: 'pro', status: 'active', invoice_id: null },
      }).success,
    ).toBe(true);
    expect(adminQuotaOverrideEnvelope.safeParse({ version: 'v1', data: { registered: true } }).success).toBe(true);
    expect(adminInviteCancellationEnvelope.safeParse({ version: 'v1', data: true }).success).toBe(true);
    expect(adminInviteCancellationEnvelope.safeParse({ version: 'v1', data: false }).success).toBe(true);
    expect(
      adminOnboardingRepairEnvelope.safeParse({ version: 'v1', data: 'onboarding-complete' }).success,
    ).toBe(true);
    expect(adminQuotaOverrideEnvelope.safeParse({ version: 'v2', data: { registered: true } }).success).toBe(false);
  });

  it('whenForbiddenOwnerOrOutOfV1Fields_thenRejectedNamingField', () => {
    const cases: Array<[() => { success: boolean; error?: { issues: Array<{ message: string }> } }, string]> = [
      [() => adminSubscriptionOverrideRequest.safeParse({ reason: 'motivo valido', user_id: USER }) as never, 'user_id'],
      [() => adminSubscriptionOverrideRequest.safeParse({ reason: 'motivo valido', sub: USER }) as never, 'sub'],
      [() => adminSubscriptionOverrideRequest.safeParse({ reason: 'motivo valido', tenant_id: TENANT }) as never, 'tenant_id'],
      [() => adminSubscriptionOverrideRequest.safeParse({ reason: 'motivo valido', p_actor: USER }) as never, 'p_actor'],
      [() => adminSubscriptionOverrideRequest.safeParse({ reason: 'motivo valido', p_competencia: '2026-01-01' }) as never, 'p_competencia'],
      [() => adminQuotaOverrideRequest.safeParse({ resourceType: 'transactions', reason: 'motivo longo', role: 'super_admin' }) as never, 'role'],
      [() => adminInviteCancellationRequest.safeParse({ targetUserId: USER, tenant_id: TENANT }) as never, 'tenant_id'],
      [() => adminOnboardingRepairRequest.safeParse({ p_contract_version: 'v1' }) as never, 'p_contract_version'],
    ];
    for (const [run, field] of cases) {
      const result = run();
      expect(result.success, field).toBe(false);
      expect(JSON.stringify(result.error?.issues ?? []), field).toContain(field);
    }
  });
});
