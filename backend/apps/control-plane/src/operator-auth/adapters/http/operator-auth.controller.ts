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
  operatorLoginRequest,
  operatorMfaChallengeRequest,
  operatorMfaUnenrollRequest,
  operatorMfaVerifyRequest,
  refreshRequest,
  logoutRequest,
  type LogoutRequest,
  type OperatorLoginRequest,
  type OperatorMfaChallengeRequest,
  type OperatorMfaUnenrollRequest,
  type OperatorMfaVerifyRequest,
  type RefreshRequest,
} from '@shared/v1';
import { AuthGuard, AllowMfaPending } from '../../../auth/public';
import type { Principal } from '../../../auth/public';
import { ThrottledError } from '../runtime.adapters';
import type { SessionTokens } from '../../application/login-operator.usecase';
import { OperatorAuthError } from '../../domain/errors';
import { OperatorAuthFacade } from '../../public/operator-auth.facade';

type HttpResponse = {
  status(code: number): { json(body: unknown): unknown };
  setHeader?(name: string, value: string): unknown;
};

type OperatorRequest = { principal: Principal; ip?: string };

function fieldOf(message: string): string {
  const key = /Unrecognized key: "([^"]+)"/.exec(message);
  if (key) return key[1];
  const path = /^([A-Za-z_][\w-]*)/.exec(message);
  return path?.[1] ?? 'body';
}

@Catch(OperatorAuthError)
export class OperatorAuthErrorFilter implements ExceptionFilter {
  catch(exception: OperatorAuthError, host: ArgumentsHost): void {
    host.switchToHttp().getResponse<HttpResponse>().status(exception.status).json(exception.toEnvelope());
  }
}

@Catch(ThrottledError)
export class ThrottledErrorFilter implements ExceptionFilter {
  catch(exception: ThrottledError, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<HttpResponse>();
    response.setHeader?.('Retry-After', String(exception.retryAfterSeconds));
    response.status(429).json({ version: 'v1', error: 'operator-rate-limited' });
  }
}

/** 401/403 do guard: envelope nomeado, sem eco do motivo interno. */
@Catch(UnauthorizedException, ForbiddenException)
export class OperatorDeniedFilter implements ExceptionFilter {
  catch(exception: UnauthorizedException | ForbiddenException, host: ArgumentsHost): void {
    host
      .switchToHttp()
      .getResponse<HttpResponse>()
      .status(exception.getStatus())
      .json({ version: 'v1', error: 'operator-session-denied' });
  }
}

/** 400 de validação: nomeia o campo, sem repetir o valor recebido. */
@Catch(BadRequestException)
export class OperatorValidationFilter implements ExceptionFilter {
  catch(exception: BadRequestException, host: ArgumentsHost): void {
    const raw = (exception.getResponse() as { message?: unknown }).message;
    const messages = Array.isArray(raw) ? raw.map(String) : [String(raw ?? 'Requisição inválida')];
    host
      .switchToHttp()
      .getResponse<HttpResponse>()
      .status(400)
      .json({
        version: 'v1',
        error: 'operator-invalid-request',
        field: fieldOf(messages.join(' ')),
      });
  }
}

@Controller('auth')
@UseFilters(
  OperatorAuthErrorFilter,
  ThrottledErrorFilter,
  OperatorDeniedFilter,
  OperatorValidationFilter,
)
export class OperatorAuthController {
  constructor(private readonly facade: OperatorAuthFacade) {}

  private tokens(tokens: SessionTokens) {
    return {
      version: 'v1' as const,
      data: {
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        expiresIn: tokens.expiresIn,
      },
    };
  }

  @Post('login')
  @HttpCode(200)
  async login(
    @Body({ schema: operatorLoginRequest }) body: OperatorLoginRequest,
    @Req() request: { ip?: string },
  ) {
    return this.tokens(
      await this.facade.login({
        email: body.email,
        password: body.password,
        ip: request.ip ?? 'desconhecido',
      }),
    );
  }

  @Post('refresh')
  @HttpCode(200)
  async refresh(@Body({ schema: refreshRequest }) body: RefreshRequest) {
    return this.tokens(await this.facade.refresh(body.refreshToken));
  }

  @Post('logout')
  @HttpCode(200)
  @UseGuards(AuthGuard)
  @AllowMfaPending()
  async logout(
    @Req() request: OperatorRequest,
    @Body({ schema: logoutRequest }) body: LogoutRequest,
  ) {
    const { sub, jti } = request.principal;
    const result = await this.facade.logout({ sub, jti, refreshToken: body.refreshToken });
    return { version: 'v1' as const, data: result };
  }

  @Get('session')
  @UseGuards(AuthGuard)
  @AllowMfaPending()
  async session(@Req() request: OperatorRequest) {
    return {
      version: 'v1' as const,
      data: await this.facade.session(request.principal.sub, request.principal.jti),
    };
  }

  @Get('mfa/factors')
  @UseGuards(AuthGuard)
  @AllowMfaPending()
  async listFactors(@Req() request: OperatorRequest) {
    return { version: 'v1' as const, data: await this.facade.listFactors(request.principal.sub) };
  }

  @Post('mfa/enroll')
  @HttpCode(200)
  @UseGuards(AuthGuard)
  @AllowMfaPending()
  async enroll(@Req() request: OperatorRequest) {
    return { version: 'v1' as const, data: await this.facade.enroll(request.principal.sub) };
  }

  @Post('mfa/challenge')
  @HttpCode(200)
  @UseGuards(AuthGuard)
  @AllowMfaPending()
  async challenge(
    @Req() request: OperatorRequest,
    @Body({ schema: operatorMfaChallengeRequest }) body: OperatorMfaChallengeRequest,
  ) {
    return {
      version: 'v1' as const,
      data: await this.facade.challenge(request.principal.sub, body.factorId),
    };
  }

  @Post('mfa/verify')
  @HttpCode(200)
  @UseGuards(AuthGuard)
  @AllowMfaPending()
  async verify(
    @Req() request: OperatorRequest,
    @Body({ schema: operatorMfaVerifyRequest }) body: OperatorMfaVerifyRequest,
  ) {
    return {
      version: 'v1' as const,
      data: await this.facade.verify({
        sub: request.principal.sub,
        factorId: body.factorId,
        challengeId: body.challengeId,
        code: body.code,
        accessJti: request.principal.jti,
        ip: request.ip ?? 'desconhecido',
      }),
    };
  }

  @Post('mfa/unenroll')
  @HttpCode(200)
  @UseGuards(AuthGuard)
  @AllowMfaPending()
  async unenroll(
    @Req() request: OperatorRequest,
    @Body({ schema: operatorMfaUnenrollRequest }) body: OperatorMfaUnenrollRequest,
  ) {
    return { version: 'v1' as const, data: await this.facade.unenroll(request.principal.sub, body.factorId) };
  }
}
