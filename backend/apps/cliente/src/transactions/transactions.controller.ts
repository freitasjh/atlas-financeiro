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
  createTransactionRequest,
  listTransactionsQuery,
  setTransactionReconciledRequest,
  transactionsUsageQuery,
  transferRequest,
  updateTransactionRequest,
  type CreateTransactionRequest,
  type ListTransactionsQuery,
  type SetTransactionReconciledRequest,
  type TransactionEnvelope,
  type TransactionListEnvelope,
  type TransactionUsageEnvelope,
  type TransactionsUsageQuery,
  type TransferEnvelope,
  type TransferRequest,
  type UpdateTransactionRequest,
} from '@shared/v1';
import { AuthGuard } from '../auth/auth.guard';
import type { Principal } from '../auth/token-verifier';
import { TransactionsFieldErrorFilter } from './transactions-error.filter';
import { TransactionsService } from './transactions.service';

/**
 * RF-01..RF-08 — rotas congeladas na SPEC §5.4. Dono sempre de `Principal.sub`
 * (AuthGuard); nenhum payload aceita `user_id`. 404 é fixo sem PII; 409 é o
 * envelope de conflito; `DELETE` responde 204 sem corpo. As rotas `GET` da
 * fatia de leitura permanecem inalteradas (RF-08).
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

  @Post()
  @HttpCode(201)
  async create(
    @Body({ schema: createTransactionRequest }) body: CreateTransactionRequest,
    @Req() request: { principal: Principal },
  ): Promise<TransactionEnvelope> {
    return {
      version: 'v1',
      data: await this.transactions.create(request.principal.sub, body),
    };
  }

  @Post('transfer')
  @HttpCode(201)
  async transfer(
    @Body({ schema: transferRequest }) body: TransferRequest,
    @Req() request: { principal: Principal },
  ): Promise<TransferEnvelope> {
    return {
      version: 'v1',
      data: await this.transactions.transfer(request.principal.sub, body),
    };
  }

  @Patch(':id/reconciled')
  async setReconciled(
    @Param('id') id: string,
    @Body({ schema: setTransactionReconciledRequest }) body: SetTransactionReconciledRequest,
    @Req() request: { principal: Principal },
  ): Promise<TransactionEnvelope> {
    return {
      version: 'v1',
      data: await this.transactions.setReconciled(request.principal.sub, id, body),
    };
  }

  @Patch(':id')
  async update(
    @Param('id') id: string,
    @Body({ schema: updateTransactionRequest }) patch: UpdateTransactionRequest,
    @Req() request: { principal: Principal },
  ): Promise<TransactionEnvelope> {
    return {
      version: 'v1',
      data: await this.transactions.update(request.principal.sub, id, patch),
    };
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(
    @Param('id') id: string,
    @Req() request: { principal: Principal },
  ): Promise<void> {
    await this.transactions.remove(request.principal.sub, id);
  }
}
