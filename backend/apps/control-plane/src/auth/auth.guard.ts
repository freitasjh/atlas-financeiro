import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { ALLOW_MFA_PENDING_KEY } from './allow-mfa-pending.decorator';
import { buildJwtKeyring } from './jwt-keyring';
import {
  SESSION_STORE,
  assertSession,
  type SessionStore,
} from './session-store';
import { verifyToken, type Principal } from './token-verifier';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly config: ConfigService,
    private readonly reflector: Reflector,
    @Inject(SESSION_STORE) private readonly sessions: SessionStore,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<{
      headers: { authorization?: string };
      principal?: Principal;
    }>();
    const header = request.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
      throw new UnauthorizedException();
    }

    let principal: Principal;
    try {
      principal = verifyToken(header.slice(7), buildJwtKeyring(this.config));
    } catch {
      throw new UnauthorizedException();
    }

    const allowMfaPending =
      this.reflector.getAllAndOverride<boolean>(ALLOW_MFA_PENDING_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) === true;
    await assertSession(principal, this.sessions, { requireMfa: !allowMfaPending });
    request.principal = principal;
    return true;
  }
}
