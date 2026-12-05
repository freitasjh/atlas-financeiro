import { Controller, Get, Query, Req, UseFilters, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import type { DashboardKpisEnvelope } from '@shared/v1';
import { AccountsFieldErrorFilter } from '../accounts/accounts-error.filter';
import { AuthGuard } from '../auth/auth.guard';
import type { Principal } from '../auth/token-verifier';
import { DashboardService } from './dashboard.service';

/** Rota sem parâmetros: qualquer chave extra é nomeada em 400 pelo filtro. */
const dashboardKpisQuery = z.strictObject({});

/** RF-01/RF-02 — dono exclusivamente de `Principal.sub` (AuthGuard). */
@Controller('dashboard')
@UseGuards(AuthGuard)
@UseFilters(AccountsFieldErrorFilter)
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get('kpis')
  async kpis(
    @Query({ schema: dashboardKpisQuery }) _query: Record<string, never>,
    @Req() request: { principal: Principal },
  ): Promise<DashboardKpisEnvelope> {
    return { version: 'v1', data: await this.dashboard.getKpis(request.principal.sub) };
  }
}
