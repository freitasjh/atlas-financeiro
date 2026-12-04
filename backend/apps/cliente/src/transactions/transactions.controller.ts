import { Controller, Get, Query, Req, UseFilters, UseGuards } from '@nestjs/common';
import {
  listTransactionsQuery,
  transactionsUsageQuery,
  type ListTransactionsQuery,
  type TransactionListEnvelope,
  type TransactionUsageEnvelope,
  type TransactionsUsageQuery,
} from '@shared/v1';
import { AuthGuard } from '../auth/auth.guard';
import type { Principal } from '../auth/token-verifier';
import { TransactionsFieldErrorFilter } from './transactions-error.filter';
import { TransactionsService } from './transactions.service';

/**
 * RF-02/RF-03/RF-05 — rotas SOMENTE `GET` (SPEC §5.4). Dono sempre de
 * `Principal.sub` (AuthGuard); nenhum payload aceita `user_id`. Nenhum verbo de
 * escrita existe neste controller.
 */
@Controller('transactions')
@UseGuards(AuthGuard)
@UseFilters(TransactionsFieldErrorFilter)
export class TransactionsController {
  constructor(private readonly transactions: TransactionsService) {}

  @Get()
  async list(
    @Query({ schema: listTransactionsQuery }) query: ListTransactionsQuery,
    @Req() request: { principal: Principal },
  ): Promise<TransactionListEnvelope> {
    return {
      version: 'v1',
      data: await this.transactions.list(request.principal.sub, query),
    };
  }

  @Get('usage')
  async usage(
    @Query({ schema: transactionsUsageQuery }) query: TransactionsUsageQuery,
    @Req() request: { principal: Principal },
  ): Promise<TransactionUsageEnvelope> {
    return {
      version: 'v1',
      data: await this.transactions.usage(request.principal.sub, query.categoryIds),
    };
  }
}
