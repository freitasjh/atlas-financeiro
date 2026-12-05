import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { logoutRequest, type LogoutRequest } from '@shared/v1';
import { CLIENTE_DB, type NamedDatabase } from '../database/database.tokens';
import { AuthGuard } from './auth.guard';
import { withClienteAppRole } from './cliente-app-role';
import { AUTH_CONTEXT } from './jwt-config';
import { RefreshService } from './refresh-service';
import { Roles } from './roles.decorator';
import { RolesGuard } from './roles.guard';
import { SESSION_STORE, type SessionStore } from './session-store';
import type { Principal } from './token-verifier';

type AuthRequest = { principal: Principal };

/**
 * Fechamento de sessão: `me` lê `cliente.credenciais` pelo dono
 * (`Principal.sub`, nunca payload); `logout` revoga a família do refresh
 * apresentado + o jti do access atual. Idempotente: token desconhecido ou já
 * revogado ainda responde 200 — `revokeFamilyByToken` resolve para falso.
 */
@Controller('auth')
@UseGuards(AuthGuard, RolesGuard)
export class AuthController {
  constructor(
    @Inject(CLIENTE_DB) private readonly db: NamedDatabase,
    @Inject(SESSION_STORE) private readonly sessions: SessionStore,
    private readonly refresh: RefreshService,
  ) {}

  @Get('check')
  @Roles('admin')
  check(@Req() request: AuthRequest) {
    return {
      authorized: true,
      context: AUTH_CONTEXT,
      role: request.principal.role,
    };
  }

  @Get('me')
  async me(@Req() request: AuthRequest) {
    const sub = request.principal.sub;
    const row = await withClienteAppRole(this.db.pool, sub, async (client) => {
      const result = await client.query(
        'SELECT sub, email, role FROM cliente.credenciais WHERE sub = $1',
        [sub],
      );
      return result.rows[0] as { sub: string; email: string; role: string } | undefined;
    });
    if (row === undefined) throw new UnauthorizedException();
    return { version: 'v1' as const, data: { id: row.sub, email: row.email, role: row.role } };
  }

  @Post('logout')
  @HttpCode(200)
  async logout(
    @Req() request: AuthRequest,
    @Body({ schema: logoutRequest }) body: LogoutRequest,
  ) {
    const { sub, jti } = request.principal;
    if (jti !== undefined) await this.sessions.revoke(sub, jti, 'logout');
    await this.refresh.revokeFamilyByToken(body.refreshToken, sub);
    return { version: 'v1' as const, data: { revoked: true as const } };
  }
}
