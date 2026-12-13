import {
  Body,
  Catch,
  Controller,
  ForbiddenException,
  HttpCode,
  Param,
  Post,
  Req,
  UnauthorizedException,
  UseFilters,
  UseGuards,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import {
  adminInviteCancellationRequest,
  adminOnboardingRepairRequest,
  adminQuotaOverrideRequest,
  adminSubscriptionOverrideRequest,
  type AdminInviteCancellationRequest,
  type AdminOnboardingRepairRequest,
  type AdminQuotaOverrideRequest,
  type AdminSubscriptionOverrideRequest,
} from '@shared/v1';
import type { ZodType } from 'zod';
import { AuthGuard, Roles, RolesGuard, type Principal } from '../../../auth/public';
import { AdminWriteError } from '../../domain/errors';
import { AdminWritesFacade } from '../../public/admin-writes.facade';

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
  return 'body';
}

function parseBody<T>(schema: ZodType<T>, raw: unknown): T {
  const result = schema.safeParse(raw ?? {});
  if (!result.success) {
    throw new AdminWriteError('admin-write-invalid-request', 400, fieldOfIssues(result.error.issues));
  }
  return result.data;
}

function tenantIdOf(raw: string): string {
  if (!UUID_RE.test(raw)) {
    throw new AdminWriteError('admin-write-invalid-request', 400, 'tenantId');
  }
  return raw;
}

@Catch(AdminWriteError)
export class AdminWriteErrorFilter implements ExceptionFilter {
  catch(exception: AdminWriteError, host: ArgumentsHost): void {
    host.switchToHttp().getResponse<HttpResponse>().status(exception.status).json(exception.toEnvelope());
  }
}

/** 401/403 do guard: envelope nomeado por caso, sem eco do motivo interno. */
@Catch(UnauthorizedException, ForbiddenException)
export class AdminWriteDeniedFilter implements ExceptionFilter {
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

@Controller('admin/writes')
@UseFilters(AdminWriteErrorFilter, AdminWriteDeniedFilter)
export class AdminWritesController {
  constructor(private readonly facade: AdminWritesFacade) {}

  private envelope<T>(data: T): { version: 'v1'; data: T } {
    return { version: 'v1' as const, data };
  }

  @Post('tenants/:tenantId/subscription-override')
  @HttpCode(200)
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('super_admin')
  async overrideSubscription(
    @Req() request: AdminRequest,
    @Param('tenantId') tenantId: string,
    @Body() raw: unknown,
  ) {
    const body: AdminSubscriptionOverrideRequest = parseBody(adminSubscriptionOverrideRequest, raw);
    return this.envelope(
      await this.facade.overrideSubscription(request.principal.sub, tenantIdOf(tenantId), body),
    );
  }

  @Post('tenants/:tenantId/quota-overrides')
  @HttpCode(200)
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('super_admin')
  async registerQuotaOverride(
    @Req() request: AdminRequest,
    @Param('tenantId') tenantId: string,
    @Body() raw: unknown,
  ) {
    const body: AdminQuotaOverrideRequest = parseBody(adminQuotaOverrideRequest, raw);
    return this.envelope(
      await this.facade.registerQuotaOverride(request.principal.sub, tenantIdOf(tenantId), body),
    );
  }

  @Post('invite-cancellations')
  @HttpCode(200)
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('super_admin')
  async cancelInvite(@Req() request: AdminRequest, @Body() raw: unknown) {
    const body: AdminInviteCancellationRequest = parseBody(adminInviteCancellationRequest, raw);
    return this.envelope(await this.facade.cancelInvite(request.principal.sub, body.targetUserId));
  }

  @Post('tenants/:tenantId/onboarding-repair')
  @HttpCode(200)
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('super_admin')
  async repairOnboarding(
    @Req() request: AdminRequest,
    @Param('tenantId') tenantId: string,
    @Body() raw: unknown,
  ) {
    const body: AdminOnboardingRepairRequest = parseBody(adminOnboardingRepairRequest, raw);
    void body;
    return this.envelope(
      await this.facade.repairOnboarding(request.principal.sub, tenantIdOf(tenantId)),
    );
  }
}
