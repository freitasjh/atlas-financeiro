import {
  Body,
  Catch,
  Controller,
  Delete,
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
import { adminInviteRequest, type AdminInviteRequest } from '@shared/v1';
import type { ZodType } from 'zod';
import { AuthGuard, Roles, RolesGuard, type Principal } from '../../../auth/public';
import { AdminInviteError } from '../../domain/errors';
import { AdminInvitesFacade } from '../../public/admin-invites.facade';
import { InviteThrottleGuard } from './invite-throttle.guard';

type HttpResponse = {
  status(code: number): { json(body: unknown): unknown };
  setHeader?(name: string, value: string): unknown;
};

type AdminRequest = { principal: Principal };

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
    throw new AdminInviteError('admin-invite-invalid-request', 400, fieldOfIssues(result.error.issues));
  }
  return result.data;
}

@Catch(AdminInviteError)
export class AdminInviteErrorFilter implements ExceptionFilter {
  catch(exception: AdminInviteError, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<HttpResponse>();
    if (exception.retryAfterSeconds !== undefined) {
      response.setHeader?.('Retry-After', String(exception.retryAfterSeconds));
    }
    response.status(exception.status).json(exception.toEnvelope());
  }
}

/** 401/403 do guard: envelope nomeado por caso, sem eco do motivo interno. */
@Catch(UnauthorizedException, ForbiddenException)
export class AdminInviteDeniedFilter implements ExceptionFilter {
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
@UseFilters(AdminInviteErrorFilter, AdminInviteDeniedFilter)
export class AdminInvitesController {
  constructor(private readonly facade: AdminInvitesFacade) {}

  private envelope<T>(data: T): { version: 'v1'; data: T } {
    return { version: 'v1' as const, data };
  }

  @Post('invites')
  @HttpCode(200)
  @UseGuards(InviteThrottleGuard, AuthGuard, RolesGuard)
  @Roles('super_admin')
  async invite(@Req() request: AdminRequest, @Body() raw: unknown) {
    const body: AdminInviteRequest = parseBody(adminInviteRequest, raw);
    return this.envelope(await this.facade.invite(request.principal.sub, body.email));
  }

  @Delete('invites/:userId')
  @HttpCode(200)
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('super_admin')
  async deleteInvitedUser(@Req() request: AdminRequest, @Param('userId') userId: string) {
    return this.envelope(await this.facade.deleteInvitedUser(request.principal.sub, userId));
  }
}
