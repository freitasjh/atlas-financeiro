import { describe, expect, it } from 'vitest';
import { AdminReadsUseCases } from '../src/admin-reads/application/admin-reads.usecases';
import { AdminReadError } from '../src/admin-reads/domain/errors';
import type { AdminReadRepository } from '../src/admin-reads/domain/ports';
import type {
  AdminAuditRow,
  AdminInviteQuotaInput,
  AdminMrrSummary,
  AdminPendingInviteRow,
  AdminTenantBilling,
  AdminTenantListRow,
  AdminTenantOnboardingRow,
  AdminTenantRow,
  AdminTenantSwitchRow,
  AdminUsageSeriesRow,
  AdminTenantUsageRow,
  AdminMemberRow,
} from '../src/admin-reads/domain/types';

const ACTOR = '11111111-1111-4111-8111-111111111111';
const TENANT = '22222222-2222-4222-8222-222222222222';

class RecordingRepository implements AdminReadRepository {
  calls: Array<{ method: string; args: unknown[] }> = [];
  quota = 20;
  billing: AdminTenantBilling | undefined;
  usage: AdminTenantUsageRow[] | undefined;
  tenant: AdminTenantRow[] | undefined;
  errorToThrow: Error | undefined;

  private record(method: string, args: unknown[]): void {
    this.calls.push({ method, args });
    if (this.errorToThrow) throw this.errorToThrow;
  }

  async listTenants(_actor: string, input: Parameters<AdminReadRepository['listTenants']>[1]): Promise<AdminTenantListRow[]> {
    this.record('listTenants', [input]);
    return [];
  }
  async countTenants(_actor: string, input: Parameters<AdminReadRepository['countTenants']>[1]): Promise<number> {
    this.record('countTenants', [input]);
    return 0;
  }
  async getTenant(_actor: string, tenantId: string): Promise<AdminTenantRow[]> {
    this.record('getTenant', [tenantId]);
    return this.tenant ?? [];
  }
  async listMembers(_actor: string, tenantId: string): Promise<AdminMemberRow[]> {
    this.record('listMembers', [tenantId]);
    return [];
  }
  async listAuditPage(_actor: string, input: Parameters<AdminReadRepository['listAuditPage']>[1]): Promise<AdminAuditRow[]> {
    this.record('listAuditPage', [input]);
    return [];
  }
  async getTenantBilling(_actor: string, tenantId: string): Promise<AdminTenantBilling> {
    this.record('getTenantBilling', [tenantId]);
    if (!this.billing) throw new AdminReadError('tenant-not-found', 404);
    return this.billing;
  }
  async getTenantUsage(_actor: string, tenantId: string): Promise<AdminTenantUsageRow[]> {
    this.record('getTenantUsage', [tenantId]);
    if (!this.usage) throw new AdminReadError('plan-limits-missing', 500);
    return this.usage;
  }
  async listTenantSwitches(_actor: string, input: Parameters<AdminReadRepository['listTenantSwitches']>[1]): Promise<AdminTenantSwitchRow[]> {
    this.record('listTenantSwitches', [input]);
    return [];
  }
  async usageSeries(_actor: string, input: Parameters<AdminReadRepository['usageSeries']>[1]): Promise<AdminUsageSeriesRow[]> {
    this.record('usageSeries', [input]);
    return [];
  }
  async mrrSummary(_actor: string, input: Parameters<AdminReadRepository['mrrSummary']>[1]): Promise<AdminMrrSummary> {
    this.record('mrrSummary', [input]);
    return {
      competencia: input.competencia, mrr_cents: 0, active_count: 0,
      past_due_count: 0, overdue_cents: 0, overdue_count: 0,
    };
  }
  async listPendingInvites(_actor: string, input: Parameters<AdminReadRepository['listPendingInvites']>[1]): Promise<AdminPendingInviteRow[]> {
    this.record('listPendingInvites', [input]);
    return [];
  }
  async tenantOnboardingState(_actor: string, tenantId: string): Promise<AdminTenantOnboardingRow[]> {
    this.record('tenantOnboardingState', [tenantId]);
    return [];
  }
  async inviteQuota(actor: string): Promise<number> {
    this.record('inviteQuota', [actor]);
    return this.quota;
  }
}

function setup() {
  const repo = new RecordingRepository();
  return { repo, usecases: new AdminReadsUseCases(repo) };
}

describe('admin-reads use cases: clamps, whitelists e ator (RF-05..RF-09)', () => {
  it('whenListTenantsLimitAbove100_thenClampedTo100InPortCall', async () => {
    const { repo, usecases } = setup();
    await usecases.listTenants(ACTOR, { limit: 500, offset: -3 });
    expect(repo.calls).toEqual([
      { method: 'listTenants', args: [{ search: undefined, status: undefined, sort: 'created_at', dir: 'desc', limit: 100, offset: 0 }] },
    ]);
  });

  it('whenListTenantsSortInvalid_thenTenantSortInvalidNamed', async () => {
    const { usecases } = setup();
    await expect(usecases.listTenants(ACTOR, { sort: 'owner_user_id' })).rejects.toMatchObject({
      code: 'tenant-sort-invalid', status: 400,
    });
    await expect(usecases.listTenants(ACTOR, { dir: 'sideways' })).rejects.toMatchObject({
      code: 'tenant-sort-invalid', status: 400,
    });
  });

  it('whenListTenantsStatusInvalid_thenTenantStatusInvalidNamed', async () => {
    const { usecases } = setup();
    await expect(usecases.listTenants(ACTOR, { status: 'bogus' })).rejects.toMatchObject({
      code: 'tenant-status-invalid', status: 400,
    });
    await expect(usecases.countTenants(ACTOR, { status: 'bogus' })).rejects.toMatchObject({
      code: 'tenant-status-invalid', status: 400,
    });
  });

  it('whenAuditActionInvalid_thenTenantAuditActionInvalidNamed', async () => {
    const { repo, usecases } = setup();
    await expect(usecases.listAuditPage(ACTOR, { action: 'bogus' })).rejects.toMatchObject({
      code: 'tenant-audit-action-invalid', status: 400,
    });
    expect(repo.calls).toEqual([]);
    await usecases.listAuditPage(ACTOR, { action: 'mfa_enrolled', limit: 0, offset: -1 });
    expect(repo.calls).toEqual([
      { method: 'listAuditPage', args: [{ tenant: undefined, action: 'mfa_enrolled', limit: 1, offset: 0 }] },
    ]);
  });

  it('whenSwitchesAndInvitesPage_thenClampsApplied', async () => {
    const { repo, usecases } = setup();
    await usecases.listTenantSwitches(ACTOR, { limit: 999, offset: -2 });
    await usecases.listPendingInvites(ACTOR, { offset: 5 });
    expect(repo.calls).toEqual([
      { method: 'listTenantSwitches', args: [{ tenant: undefined, limit: 100, offset: 0 }] },
      { method: 'listPendingInvites', args: [{ limit: 20, offset: 5 }] },
    ]);
  });

  it('whenUsageSeriesDefaults_thenWindowIs12MonthsEndingCurrentSpMonth', async () => {
    const { repo, usecases } = setup();
    await usecases.usageSeries(ACTOR, {}, new Date('2026-12-15T12:00:00Z'));
    expect(repo.calls[0]).toEqual({
      method: 'usageSeries',
      args: [{ from: '2026-01-01', to: '2026-12-01', tenant: undefined }],
    });
  });

  it('whenUsageSeriesRangeInvalid_thenUsageRangeInvalidNamed', async () => {
    const { usecases } = setup();
    await expect(
      usecases.usageSeries(ACTOR, { from: '2026-06-01', to: '2026-01-01' }),
    ).rejects.toMatchObject({ code: 'usage-range-invalid', status: 400 });
    await expect(
      usecases.usageSeries(ACTOR, { from: '2024-01-01', to: '2026-12-01' }),
    ).rejects.toMatchObject({ code: 'usage-range-invalid', status: 400 });
    // exatamente 24 meses passa
    await expect(
      usecases.usageSeries(ACTOR, { from: '2025-01-01', to: '2026-12-01' }),
    ).resolves.toEqual([]);
  });

  it('whenMrrSummaryWithoutCompetencia_thenDefaultsCurrentSpMonth', async () => {
    const { repo, usecases } = setup();
    const result = await usecases.mrrSummary(ACTOR, {}, new Date('2026-12-15T12:00:00Z'));
    expect(result.competencia).toBe('2026-12-01');
    expect(repo.calls[0]?.args).toEqual([{ competencia: '2026-12-01' }]);
  });

  it('whenInviteQuota_thenActorComesFromPrincipalNotPayload', async () => {
    const { repo, usecases } = setup();
    repo.quota = 17;
    await expect(usecases.inviteQuota(ACTOR)).resolves.toBe(17);
    expect(repo.calls).toEqual([{ method: 'inviteQuota', args: [ACTOR] }]);
    const input: AdminInviteQuotaInput = {};
    expect(input).toEqual({});
  });

  it('whenUsageWithoutTenant_thenNamed400AndRepoNotCalled', async () => {
    const { repo, usecases } = setup();
    await expect(usecases.tenantUsage(ACTOR, '')).rejects.toMatchObject({
      code: 'usage-tenant-required', status: 400,
    });
    expect(repo.calls).toEqual([]);
    repo.usage = [{ resource: 'members', used: 0, limit_max: null }];
    await usecases.tenantUsage(ACTOR, TENANT);
    expect(repo.calls).toEqual([{ method: 'getTenantUsage', args: [TENANT] }]);
  });
});
