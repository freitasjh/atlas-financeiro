import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Post,
  Req,
  Res,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import {
  passwordChangeRequest,
  passwordSetRequest,
  recoveryAcceptedEnvelope,
  recoveryIntrospectRequest,
  recoveryRequest,
  signupRequest,
  type PasswordChangeRequest,
  type PasswordSetRequest,
  type RecoveryIntrospectRequest,
  type RecoveryRequest,
  type SignupRequest,
} from '@shared/v1';
import { AuthGuard } from './auth.guard';
import {
  AuthFlowError,
  AuthFlowErrorFilter,
  AuthFlowFieldErrorFilter,
  AuthFlowThrottleFilter,
  AuthFlowThrottledException,
} from './auth-flow-errors';
import {
  LOGIN_THROTTLE,
  ThrottledException,
  withLoginThrottle,
  type LoginThrottle,
} from './login-throttle';
import { PasswordChangeService } from './password-change.service';
import { RecoveryService, RECOVERY_TTL_SECONDS } from './recovery.service';
import { RolesGuard } from './roles.guard';
import { SignupService } from './signup.service';
import type { Principal } from './token-verifier';

type HttpResponse = { setHeader(name: string, value: string): unknown };
type PublicRequest = {
  ip?: string;
  headers?: { cookie?: string };
};
type AuthRequest = { principal: Principal };

const ACCEPTED = recoveryAcceptedEnvelope.parse({ version: 'v1', data: { accepted: true } });
const ACK = { version: 'v1' as const, data: { updated: true as const } };
const COOKIE = 'pendingAuthIntent';
// SameSite=Lax mantém o smoke local; Secure só em produção, sem afrouxar dev.
const COOKIE_FLAGS = process.env.NODE_ENV === 'production' ? '; Secure' : '';

function pendingIntentCookie(cookie: string | undefined): [string, string, string] | null {
  const pair = cookie?.split(';').map((item) => item.trim())
    .find((item) => item.startsWith(`${COOKIE}=`));
  if (pair === undefined) return null;
  const parts = pair.slice(COOKIE.length + 1).split(':');
  return parts.length === 3 ? [parts[0], parts[1], parts[2]] : null;
}

/** Rotas públicas dos três fluxos — nenhum AuthGuard nesta classe. */
@Controller('auth')
@UseFilters(AuthFlowFieldErrorFilter, AuthFlowErrorFilter, AuthFlowThrottleFilter)
export class AuthFlowsPublicController {
  constructor(
    private readonly signup: SignupService,
    private readonly recovery: RecoveryService,
    @Inject(LOGIN_THROTTLE) private readonly throttle: LoginThrottle,
  ) {}

  @Post('signup')
  @HttpCode(201)
  async signupRoute(@Body({ schema: signupRequest }) body: SignupRequest): Promise<unknown> {
    await this.signup.signup(body);
    return ACCEPTED;
  }

  @Post('recovery/request')
  @HttpCode(202)
  async recoveryRequest(
    @Body({ schema: recoveryRequest }) body: RecoveryRequest,
    @Req() request: PublicRequest,
  ): Promise<unknown> {
    try {
      await withLoginThrottle(this.throttle, request.ip ?? 'desconhecido', () =>
        this.recovery.request(body.email),
      );
    } catch (error) {
      if (error instanceof ThrottledException) {
        throw new AuthFlowThrottledException(error.retryAfterSeconds);
      }
      throw error;
    }
    return ACCEPTED;
  }

  @Post('recovery/introspect')
  @HttpCode(200)
  async introspect(
    @Body({ schema: recoveryIntrospectRequest }) body: RecoveryIntrospectRequest,
    @Res({ passthrough: true }) response: HttpResponse,
  ): Promise<unknown> {
    const { sub, ...intent } = await this.recovery.introspect(body.token);
    // Intenção ativa no DB antes do cookie: mesmo handler, zero janela sem guarda.
    response.setHeader(
      'Set-Cookie',
      `${COOKIE}=${sub}:${intent.origem}:${intent.intentId}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${RECOVERY_TTL_SECONDS}${COOKIE_FLAGS}`,
    );
    return { version: 'v1' as const, data: intent };
  }

  @Get('password/intent')
  @HttpCode(200)
  async intentStatus(@Req() request: PublicRequest): Promise<unknown> {
    const parts = pendingIntentCookie(request.headers?.cookie);
    if (parts === null) throw new AuthFlowError('intent-invalid', 410);
    const [sub, origem, intentId] = parts;
    return { version: 'v1' as const, data: await this.recovery.status(sub, origem, intentId) };
  }

  @Post('password/set')
  @HttpCode(200)
  async passwordSet(
    @Body({ schema: passwordSetRequest }) body: PasswordSetRequest,
    @Res({ passthrough: true }) response: HttpResponse,
  ): Promise<unknown> {
    await this.recovery.setPassword(body.intentId, body.token, body.password);
    response.setHeader(
      'Set-Cookie',
      `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${COOKIE_FLAGS}`,
    );
    return ACK;
  }
}

/** Rota guardada: re-verificação da senha atual com dono por `Principal.sub`. */
@Controller('auth')
@UseGuards(AuthGuard, RolesGuard)
@UseFilters(AuthFlowFieldErrorFilter, AuthFlowErrorFilter)
export class AuthFlowsProtectedController {
  constructor(private readonly change: PasswordChangeService) {}

  @Post('password/change')
  @HttpCode(200)
  async changePassword(
    @Req() request: AuthRequest,
    @Body({ schema: passwordChangeRequest }) body: PasswordChangeRequest,
  ): Promise<unknown> {
    await this.change.change(request.principal.sub, body.currentPassword, body.password);
    return ACK;
  }
}
