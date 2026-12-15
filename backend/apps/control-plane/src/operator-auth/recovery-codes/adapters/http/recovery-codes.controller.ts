import {
  BadRequestException,
  Body,
  Catch,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Post,
  Req,
  UnauthorizedException,
  UseFilters,
  UseGuards,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import {
  operatorRecoveryCodeConsumeRequest,
  operatorRecoveryCodeGenerateRequest,
  operatorRecoveryCodesRegenerateRequest,
  type OperatorRecoveryCodeConsumeRequest,
  type OperatorRecoveryCodesRegenerateRequest,
} from '@shared/v1';
import type { ZodType } from 'zod';
import { AllowMfaPending, AuthGuard, Roles, RolesGuard, type Principal } from '../../../../auth/public';
import { RecoveryCodeError } from '../../domain/errors';
import { RecoveryCodesFacade } from '../../public/recovery-codes.facade';

type HttpResponse = {
  status(code: number): { json(body: unknown): unknown };
};

type RecoveryRequest = { principal: Principal };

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
    throw new RecoveryCodeError('operator-recovery-invalid-request', 400, fieldOfIssues(result.error.issues));
  }
  return result.data;
}

/**
 * Filtro único do subcontexto: erros nomeados de domínio, negações do guard
 * (401/403 nomeadas, molde admin-writes) e 500 residual nomeado — nunca ecoa
 * motivo interno, código, hash ou identificador.
 */
@Catch()
export class RecoveryCodeErrorFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const response = http.getResponse<HttpResponse>();
    if (exception instanceof RecoveryCodeError) {
      response.status(exception.status).json(exception.toEnvelope());
      return;
    }
    if (exception instanceof UnauthorizedException) {
      response.status(401).json({ version: 'v1', error: 'operator-unauthenticated' });
      return;
    }
    if (exception instanceof ForbiddenException) {
      const request = http.getRequest<RecoveryRequest & { principal?: Principal }>();
      const principal = request.principal;
      const message = exception.message ?? '';
      const mfaPending =
        message.includes('MFA') ||
        (principal?.role === 'super_admin' && principal.mfa !== true);
      response
        .status(403)
        .json({ version: 'v1', error: mfaPending ? 'operator-mfa-required' : 'operator-not-admin' });
      return;
    }
    if (exception instanceof BadRequestException) {
      response
        .status(400)
        .json({ version: 'v1', error: 'operator-recovery-invalid-request', field: 'body' });
      return;
    }
    response.status(500).json({ version: 'v1', error: 'mfa-recovery-failed' });
  }
}

@Controller('auth/mfa/recovery-codes')
@UseFilters(RecoveryCodeErrorFilter)
export class RecoveryCodesController {
  constructor(private readonly facade: RecoveryCodesFacade) {}

  private envelope<T>(data: T): { version: 'v1'; data: T } {
    return { version: 'v1' as const, data };
  }

  @Post('generate')
  @HttpCode(200)
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('super_admin')
  async generate(@Req() request: RecoveryRequest, @Body() raw: unknown) {
    parseBody(operatorRecoveryCodeGenerateRequest, raw);
    return this.envelope(await this.facade.generate(request.principal.sub));
  }

  @Get('status')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('super_admin')
  async status(@Req() request: RecoveryRequest) {
    return this.envelope(await this.facade.status(request.principal.sub));
  }

  @Post('regenerate')
  @HttpCode(200)
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('super_admin')
  async regenerate(@Req() request: RecoveryRequest, @Body() raw: unknown) {
    const body: OperatorRecoveryCodesRegenerateRequest = parseBody(
      operatorRecoveryCodesRegenerateRequest,
      raw,
    );
    return this.envelope(await this.facade.regenerate(request.principal.sub, body.confirmation));
  }

  // Única exceção aal1 (§3): quem consome está com MFA pendente por definição.
  @Post('consume')
  @HttpCode(200)
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('super_admin')
  @AllowMfaPending()
  async consume(@Req() request: RecoveryRequest, @Body() raw: unknown) {
    const body: OperatorRecoveryCodeConsumeRequest = parseBody(operatorRecoveryCodeConsumeRequest, raw);
    return this.envelope(
      await this.facade.consume(request.principal.sub, request.principal.jti ?? '', body.code),
    );
  }
}
