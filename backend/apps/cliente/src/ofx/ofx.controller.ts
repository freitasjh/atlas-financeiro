import { Body, Controller, HttpCode, Post, Req, UseFilters, UseGuards } from '@nestjs/common';
import { ofxImportRequest, type OfxImportEnvelope, type OfxImportRequest } from '@shared/v1';
import { AuthGuard } from '../auth/auth.guard';
import type { Principal } from '../auth/token-verifier';
import { TransactionsFieldErrorFilter } from '../transactions/transactions-error.filter';
import { OfxService } from './ofx.service';

/** RF-01/RF-02 — `POST /ofx/import`: dono de `Principal.sub`, nada no payload. */
@Controller('ofx')
@UseGuards(AuthGuard)
@UseFilters(TransactionsFieldErrorFilter)
export class OfxController {
  constructor(private readonly ofx: OfxService) {}

  @Post('import')
  @HttpCode(201)
  async import(
    @Body({ schema: ofxImportRequest }) body: OfxImportRequest,
    @Req() request: { principal: Principal },
  ): Promise<OfxImportEnvelope> {
    return { version: 'v1', data: await this.ofx.importRows(request.principal.sub, body) };
  }
}
