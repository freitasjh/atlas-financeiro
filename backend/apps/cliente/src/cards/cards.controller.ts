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
  createCreditCardRequest,
  createInvoiceRequest,
  installmentsRequest,
  listInvoicesQuery,
  payInvoiceRequest,
  setDefaultCardRequest,
  updateCreditCardRequest,
  cardPurchaseRequest,
  type CardPurchaseRequest,
  type CreditCardEnvelope,
  type CreditCardListEnvelope,
  type CreateCreditCardRequest,
  type CreateInvoiceRequest,
  type InstallmentsEnvelope,
  type InstallmentsRequest,
  type InvoiceEnvelope,
  type InvoiceListEnvelope,
  type InvoiceTotalEnvelope,
  type ListInvoicesQuery,
  type PayInvoiceEnvelope,
  type PayInvoiceRequest,
  type SetDefaultCardRequest,
  type UpdateCreditCardRequest,
} from '@shared/v1';
import { AuthGuard } from '../auth/auth.guard';
import type { Principal } from '../auth/token-verifier';
import { CardsFieldErrorFilter } from './cards-error.filter';
import { CardsService } from './cards.service';

/** Dono sempre de `Principal.sub`; nenhum payload aceita `user_id` ou valor de fatura. */
@Controller('credit-cards')
@UseGuards(AuthGuard)
@UseFilters(CardsFieldErrorFilter)
export class CardsController {
  constructor(private readonly cards: CardsService) {}

  @Get()
  async list(@Req() request: { principal: Principal }): Promise<CreditCardListEnvelope> {
    return { version: 'v1', data: await this.cards.listCards(request.principal.sub) };
  }

  @Post()
  @HttpCode(201)
  async create(
    @Body({ schema: createCreditCardRequest }) body: CreateCreditCardRequest,
    @Req() request: { principal: Principal },
  ): Promise<CreditCardEnvelope> {
    return { version: 'v1', data: await this.cards.createCard(request.principal.sub, body) };
  }

  @Patch(':id')
  async update(
    @Param('id') id: string,
    @Body({ schema: updateCreditCardRequest }) patch: UpdateCreditCardRequest,
    @Req() request: { principal: Principal },
  ): Promise<CreditCardEnvelope> {
    return { version: 'v1', data: await this.cards.updateCard(request.principal.sub, id, patch) };
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(
    @Param('id') id: string,
    @Req() request: { principal: Principal },
  ): Promise<void> {
    await this.cards.removeCard(request.principal.sub, id);
  }

  @Post('set-default')
  @HttpCode(204)
  async setDefault(
    @Body({ schema: setDefaultCardRequest }) body: SetDefaultCardRequest,
    @Req() request: { principal: Principal },
  ): Promise<void> {
    await this.cards.setDefaultCard(request.principal.sub, body.cardId);
  }

  @Post('purchases')
  @HttpCode(201)
  async purchase(
    @Body({ schema: cardPurchaseRequest }) body: CardPurchaseRequest,
    @Req() request: { principal: Principal },
  ) {
    return { version: 'v1', data: await this.cards.createPurchase(request.principal.sub, body) };
  }

  @Post('installments')
  @HttpCode(201)
  async installments(
    @Body({ schema: installmentsRequest }) body: InstallmentsRequest,
    @Req() request: { principal: Principal },
  ): Promise<InstallmentsEnvelope> {
    return { version: 'v1', data: await this.cards.createInstallments(request.principal.sub, body) };
  }
}

@Controller('invoices')
@UseGuards(AuthGuard)
@UseFilters(CardsFieldErrorFilter)
export class InvoicesController {
  constructor(private readonly cards: CardsService) {}

  @Get()
  async list(
    @Query({ schema: listInvoicesQuery }) query: ListInvoicesQuery,
    @Req() request: { principal: Principal },
  ): Promise<InvoiceListEnvelope> {
    return { version: 'v1', data: await this.cards.listInvoices(request.principal.sub, query) };
  }

  @Post()
  @HttpCode(201)
  async create(
    @Body({ schema: createInvoiceRequest }) body: CreateInvoiceRequest,
    @Req() request: { principal: Principal },
  ): Promise<InvoiceEnvelope> {
    return { version: 'v1', data: await this.cards.createInvoice(request.principal.sub, body) };
  }

  @Post(':id/pay')
  @HttpCode(200)
  async pay(
    @Param('id') id: string,
    @Body({ schema: payInvoiceRequest }) body: PayInvoiceRequest,
    @Req() request: { principal: Principal },
  ): Promise<PayInvoiceEnvelope> {
    return {
      version: 'v1',
      data: await this.cards.payInvoice(request.principal.sub, id, body),
    };
  }

  @Post(':id/recalc')
  @HttpCode(200)
  async recalc(
    @Param('id') id: string,
    @Req() request: { principal: Principal },
  ): Promise<InvoiceTotalEnvelope> {
    return {
      version: 'v1',
      data: { totalCents: await this.cards.recalcInvoiceTotal(request.principal.sub, id) },
    };
  }

  @Post(':id/reopen')
  @HttpCode(200)
  async reopen(
    @Param('id') id: string,
    @Req() request: { principal: Principal },
  ): Promise<InvoiceEnvelope> {
    return { version: 'v1', data: await this.cards.reopenInvoice(request.principal.sub, id) };
  }
}
