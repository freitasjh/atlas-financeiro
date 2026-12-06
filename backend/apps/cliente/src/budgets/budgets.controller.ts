import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import {
  createBudgetRequest,
  listBudgetsQuery,
  updateBudgetRequest,
  type BudgetEnvelope,
  type BudgetListEnvelope,
  type CreateBudgetRequest,
  type ListBudgetsQuery,
  type UpdateBudgetRequest,
} from '@shared/v1';
import { AuthGuard } from '../auth/auth.guard';
import type { Principal } from '../auth/token-verifier';
import { BudgetFieldErrorFilter } from './budgets-error.filter';
import { BudgetsService } from './budgets.service';

/**
 * D-02/D-05 — rotas congeladas na SPEC §5.3. Dono sempre de `Principal.sub`
 * (AuthGuard); nenhum payload aceita `user_id`. 404 é fixo sem PII, 409 é o
 * envelope tipado e DELETE responde 204 sem corpo.
 */
@Controller('budgets')
@UseGuards(AuthGuard)
@UseFilters(BudgetFieldErrorFilter)
export class BudgetsController {
  constructor(private readonly budgets: BudgetsService) {}

  @Get()
  async list(
    @Query({ schema: listBudgetsQuery }) query: ListBudgetsQuery,
    @Req() request: { principal: Principal },
  ): Promise<BudgetListEnvelope> {
    return {
      version: 'v1',
      data: await this.budgets.list(request.principal.sub, query.month),
    };
  }

  @Post()
  @HttpCode(201)
  async create(
    @Body({ schema: createBudgetRequest }) body: CreateBudgetRequest,
    @Req() request: { principal: Principal },
  ): Promise<BudgetEnvelope> {
    return {
      version: 'v1',
      data: await this.budgets.create(request.principal.sub, body),
    };
  }

  @Patch(':id')
  async update(
    @Param('id') id: string,
    @Body({ schema: updateBudgetRequest }) patch: UpdateBudgetRequest,
    @Req() request: { principal: Principal },
  ): Promise<BudgetEnvelope> {
    return {
      version: 'v1',
      data: await this.budgets.update(request.principal.sub, id, patch),
    };
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(
    @Param('id') id: string,
    @Req() request: { principal: Principal },
  ): Promise<void> {
    await this.budgets.delete(request.principal.sub, id);
  }
}
