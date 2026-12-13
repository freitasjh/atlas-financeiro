import {
  Catch,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Query,
  Req,
  UnauthorizedException,
  UseFilters,
  UseGuards,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import {
  adminCountTenantsQuery,
  adminListAuditQuery,
  adminListPendingInvitesQuery,
  adminListTenantsQuery,
  adminListTenantSwitchesQuery,
  adminMrrSummaryQuery,
  adminUsageSeriesQuery,
  type AdminCountTenantsQuery,
  type AdminListAuditQuery,
  type AdminListPendingInvitesQuery,
  type AdminListTenantsQuery,
  type AdminListTenantSwitchesQuery,
  type AdminMrrSummaryQuery,
  type AdminUsageSeriesQuery,
} from '@shared/v1';
import type { ZodType } from 'zod';
import { AuthGuard, Roles, RolesGuard, type Principal } from '../../../auth/public';
import { AdminReadError } from '../../domain/errors';
import { AdminReadsFacade } from '../../public/admin-reads.facade';

type HttpResponse = {
  status(code: number): { json(body: unknown): unknown };
};

type AdminRequest = { principal: Principal };

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

function fieldOfIssues(
  issues: ReadonlyArray<{ path: readonly PropertyKey[]; message: string }>,
): string {
  for (const issue of issues) {
    const key = /Unrecognized key: "([^"]+)"/.exec(issue.message);
    if (key) return key[1];
    const first = issue.path[0];
    if (typeof first === 'string' && first.length > 0) return first;
  }
  return 'query';
}

function parseQuery<T>(schema: ZodType<T>, raw: Record<string, unknown>): T {
  const result = schema.safeParse(raw);
  if (!result.success) {
    throw new AdminReadError('admin-read-invalid-request', 400, fieldOfIssues(result.error.issues));
  }
  return result.data;
}

function tenantIdOf(raw: string): string {
  if (!UUID_RE.test(raw)) {
    throw new AdminReadError('admin-read-invalid-request', 400, 'tenantId');
  }
  return raw;
}

@Catch(AdminReadError)
export class AdminReadErrorFilter implements ExceptionFilter {
  catch(exception: AdminReadError, host: ArgumentsHost): void {
    host.switchToHttp().getResponse<HttpResponse>().status(exception.status).json(exception.toEnvelope());
  }
}

/** 401/403 do guard: envelope nomeado por caso, sem eco do motivo interno. */
@Catch(UnauthorizedException, ForbiddenException)
export class AdminReadDeniedFilter implements ExceptionFilter {
  catch(exception: UnauthorizedException | ForbiddenException, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const response = http.getResponse<HttpResponse>();
    const status = exception.getStatus();
    if (status === 401) {
      response.status(401).json({ version: 'v1', error: 'operator-unauthenticated' });
      return;
    }
    const request = http.getRequest<AdminRequest & { principal?: Principal }>();
    const principal = request.principal;
    const message = exception.message ?? '';
    const mfaPending =
      message.includes('MFA') ||
      (principal?.role === 'super_admin' && principal.mfa !== true);
    response
      .status(403)
      .json({ version: 'v1', error: mfaPending ? 'operator-mfa-required' : 'operator-not-admin' });
  }
}

@Controller('admin/reads')
@UseFilters(AdminReadErrorFilter, AdminReadDeniedFilter)
export class AdminReadsController {
  constructor(private readonly facade: AdminReadsFacade) {}

  private envelope<T>(data: T): { version: 'v1'; data: T } {
    return { version: 'v1' as const, data };
  }

  @Get('tenants')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('super_admin')
  async listTenants(
    @Req() request: AdminRequest,
    @Query() raw: Record<string, unknown>,
  ) {
    const query: AdminListTenantsQuery = parseQuery(adminListTenantsQuery, raw);
    return this.envelope(await this.facade.listTenants(request.principal.sub, query));
  }

  @Get('tenants/count')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('super_admin')
  async countTenants(
    @Req() request: AdminRequest,
    @Query() raw: Record<string, unknown>,
  ) {
    const query: AdminCountTenantsQuery = parseQuery(adminCountTenantsQuery, raw);
    return this.envelope(await this.facade.countTenants(request.principal.sub, query));
  }

  @Get('tenants/:tenantId')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('super_admin')
  async getTenant(@Req() request: AdminRequest, @Param('tenantId') tenantId: string) {
    return this.envelope(
      await this.facade.getTenant(request.principal.sub, tenantIdOf(tenantId)),
    );
  }

  @Get('tenants/:tenantId/members')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('super_admin')
  async listMembers(@Req() request: AdminRequest, @Param('tenantId') tenantId: string) {
    return this.envelope(
      await this.facade.listMembers(request.principal.sub, tenantIdOf(tenantId)),
    );
  }

  @Get('audit')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('super_admin')
  async listAuditPage(
    @Req() request: AdminRequest,
    @Query() raw: Record<string, unknown>,
  ) {
    const query: AdminListAuditQuery = parseQuery(adminListAuditQuery, raw);
    return this.envelope(await this.facade.listAuditPage(request.principal.sub, query));
  }

  @Get('tenants/:tenantId/billing')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('super_admin')
  async tenantBilling(@Req() request: AdminRequest, @Param('tenantId') tenantId: string) {
    return this.envelope(
      await this.facade.tenantBilling(request.principal.sub, tenantIdOf(tenantId)),
    );
  }

  @Get('tenants/:tenantId/usage')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('super_admin')
  async tenantUsage(@Req() request: AdminRequest, @Param('tenantId') tenantId: string) {
    return this.envelope(
      await this.facade.tenantUsage(request.principal.sub, tenantIdOf(tenantId)),
    );
  }

  @Get('tenant-switches')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('super_admin')
  async listTenantSwitches(
    @Req() request: AdminRequest,
    @Query() raw: Record<string, unknown>,
  ) {
    const query: AdminListTenantSwitchesQuery = parseQuery(adminListTenantSwitchesQuery, raw);
    return this.envelope(await this.facade.listTenantSwitches(request.principal.sub, query));
  }

  @Get('usage-series')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('super_admin')
  async usageSeries(
    @Req() request: AdminRequest,
    @Query() raw: Record<string, unknown>,
  ) {
    const query: AdminUsageSeriesQuery = parseQuery(adminUsageSeriesQuery, raw);
    return this.envelope(await this.facade.usageSeries(request.principal.sub, query));
  }

  @Get('mrr-summary')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('super_admin')
  async mrrSummary(
    @Req() request: AdminRequest,
    @Query() raw: Record<string, unknown>,
  ) {
    const query: AdminMrrSummaryQuery = parseQuery(adminMrrSummaryQuery, raw);
    return this.envelope(await this.facade.mrrSummary(request.principal.sub, query));
  }

  @Get('pending-invites')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('super_admin')
  async listPendingInvites(
    @Req() request: AdminRequest,
    @Query() raw: Record<string, unknown>,
  ) {
    const query: AdminListPendingInvitesQuery = parseQuery(adminListPendingInvitesQuery, raw);
    return this.envelope(await this.facade.listPendingInvites(request.principal.sub, query));
  }

  @Get('tenants/:tenantId/onboarding-state')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('super_admin')
  async tenantOnboardingState(@Req() request: AdminRequest, @Param('tenantId') tenantId: string) {
    return this.envelope(
      await this.facade.tenantOnboardingState(request.principal.sub, tenantIdOf(tenantId)),
    );
  }

  @Get('invite-quota')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('super_admin')
  async inviteQuota(@Req() request: AdminRequest) {
    return this.envelope(await this.facade.inviteQuota(request.principal.sub));
  }
}
