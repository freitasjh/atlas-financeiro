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
import { z } from 'zod';
import {
  createAccountRequest,
  setDefaultAccountRequest,
  updateAccountRequest,
  type AccountEnvelope,
  type AccountListEnvelope,
  type CreateAccountRequest,
  type SetDefaultAccountRequest,
  type UpdateAccountRequest,
} from '@shared/v1';
import { AuthGuard } from '../auth/auth.guard';
import type { Principal } from '../auth/token-verifier';
import { AccountsFieldErrorFilter } from './accounts-error.filter';
import { AccountsService } from './accounts.service';

/** Lista não tem paginação: query desconhecida ⇒ 400 nomeando o campo. */
const listAccountsQuery = z.strictObject({});

/**
 * RF-01..RF-06 — rotas congeladas na SPEC §5.4. Dono sempre de `Principal.sub`
 * (AuthGuard); nenhum payload aceita `user_id`. 404 é fixo sem PII; 409 é o
 * envelope de conflito; `DELETE` responde 204 sem corpo. `set-default`
 * permanece inalterado e compartilha `promoteDefault`.
 */
@Controller('accounts')
@UseGuards(AuthGuard)
@UseFilters(AccountsFieldErrorFilter)
export class AccountsController {
  constructor(private readonly accounts: AccountsService) {}

  @Get()
  async list(
    @Query({ schema: listAccountsQuery }) _query: Record<string, never>,
    @Req() request: { principal: Principal },
  ): Promise<AccountListEnvelope> {
    return {
      version: 'v1',
      data: await this.accounts.list(request.principal.sub),
    };
  }

  @Post()
  @HttpCode(201)
  async create(
    @Body({ schema: createAccountRequest }) body: CreateAccountRequest,
    @Req() request: { principal: Principal },
  ): Promise<AccountEnvelope> {
    return {
      version: 'v1',
      data: await this.accounts.create(request.principal.sub, body),
    };
  }

  @Patch(':id')
  async update(
    @Param('id') id: string,
    @Body({ schema: updateAccountRequest }) patch: UpdateAccountRequest,
    @Req() request: { principal: Principal },
  ): Promise<AccountEnvelope> {
    return {
      version: 'v1',
      data: await this.accounts.update(request.principal.sub, id, patch),
    };
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(
    @Param('id') id: string,
    @Req() request: { principal: Principal },
  ): Promise<void> {
    await this.accounts.remove(request.principal.sub, id);
  }

  @Post('set-default')
  @HttpCode(204)
  async setDefault(
    @Body({ schema: setDefaultAccountRequest }) body: SetDefaultAccountRequest,
    @Req() request: { principal: Principal },
  ): Promise<void> {
    await this.accounts.setDefaultAccount(request.principal.sub, body.accountId);
  }
}
