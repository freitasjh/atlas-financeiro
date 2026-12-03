import {
  Body,
  Controller,
  HttpCode,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  setDefaultAccountRequest,
  type SetDefaultAccountRequest,
} from '@shared/v1';
import { AuthGuard } from '../auth/auth.guard';
import type { Principal } from '../auth/token-verifier';
import { AccountsService } from './accounts.service';

/**
 * RF-03 — borda `accounts` no app dono. Dono derivado do token (AuthGuard),
 * nunca do payload; sucesso é 204 sem corpo (setDefaultAccountResponse=z.void()).
 */
@Controller('accounts')
@UseGuards(AuthGuard)
export class AccountsController {
  constructor(private readonly accounts: AccountsService) {}

  @Post('set-default')
  @HttpCode(204)
  async setDefault(
    @Body({ schema: setDefaultAccountRequest }) body: SetDefaultAccountRequest,
    @Req() request: { principal: Principal },
  ): Promise<void> {
    await this.accounts.setDefaultAccount(request.principal.sub, body.accountId);
  }
}
