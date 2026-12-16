import { Controller, Get, Query, Req, UseFilters, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import type { RuleListEnvelope } from '@shared/v1';
import { AuthGuard } from '../../../auth/auth.guard';
import type { Principal } from '../../../auth/token-verifier';
import { RulesFacade } from '../../public/rules.facade';
import { RulesErrorFilter } from './rules-error.filter';

/** Lista não tem paginação: query desconhecida ⇒ 400 nomeando o campo. */
const listRulesQuery = z.strictObject({});

/**
 * RF-05 / D-05 — `GET /rules` sob `AuthGuard`. Dono sempre de `Principal.sub`;
 * nenhum payload aceita dono. O guard não exige papel administrativo: cada
 * usuário autenticado lê apenas as próprias regras.
 */
@Controller('rules')
@UseGuards(AuthGuard)
@UseFilters(RulesErrorFilter)
export class RulesController {
  constructor(private readonly rules: RulesFacade) {}

  @Get()
  async list(
    @Query({ schema: listRulesQuery }) _query: Record<string, never>,
    @Req() request: { principal: Principal },
  ): Promise<RuleListEnvelope> {
    return {
      version: 'v1',
      data: await this.rules.list(request.principal.sub),
    };
  }
}
