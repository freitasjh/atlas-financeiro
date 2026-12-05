import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { z } from 'zod';
import {
  cardThemeSchema,
  cardsErrorEnvelope,
  invoiceStatusSchema,
  transactionTypeSchema,
  type CardPurchaseRequest,
  type CardsError,
  type CreateCreditCardRequest,
  type CreateInvoiceRequest,
  type CreditCardItem,
  type InvoiceItem,
  type InstallmentsRequest,
  type ListInvoicesQuery,
  type PayInvoiceRequest,
  type UpdateCreditCardRequest,
} from '@shared/v1';
import { accounts } from '../accounts/accounts.schema';
import { categories } from '../categories/categories.schema';
import {
  lockAccountsForBalance,
  recalcAccountBalances,
  utcToday,
} from '../transactions/transactions.service';
import {
  CARD_COLUMNS,
  INVOICE_COLUMNS,
  TRANSACTION_COLUMNS,
  cardTransactions,
  creditCards,
  installmentPlans,
  invoices,
} from './cards.schema';
import {
  addMonthsLocalISO,
  assertInvoiceTransition,
  assertSafeCents,
  centsFromDatabase,
  localDateOrDefault,
  routeInvoiceCycle,
  splitInstallmentsExact,
  todayLocalISO,
} from './cards.formulas';

const UUID = z.uuid();
/** `23505` UNIQUE / `40P01` deadlock / `40001` serialização — sem retry. */
const WRITE_CONFLICT_CODES = new Set(['23505', '40P01', '40001']);
type Tx = Parameters<Parameters<NodePgDatabase['transaction']>[0]>[0];

interface CardRow {
  id: string;
  name: string;
  accountId: string;
  limitCents: number;
  closingDay: number;
  dueDay: number;
  last4: string | null;
  holderName: string | null;
  expiryMmAa: string | null;
  theme: string;
  isDefault: boolean;
}

interface InvoiceRow {
  id: string;
  creditCardId: string;
  periodStart: string;
  periodEnd: string;
  dueDate: string;
  status: string;
  totalCents: number;
  paidCents: number;
  paidAt: Date | null;
}

interface TransactionRow {
  id: string;
  accountId: string;
  invoiceId: string | null;
  categoryId: string | null;
  installmentPlanId: string | null;
  installmentNumber: number | null;
  amountCents: number;
  type: string;
  description: string;
  date: string;
  isTransfer: boolean;
}

function named(error: CardsError, status: 404 | 409): never {
  const body = cardsErrorEnvelope.parse({ version: 'v1', error });
  if (status === 404) throw new NotFoundException(body);
  throw new ConflictException(body);
}

function isWriteConflict(error: unknown): boolean {
  const direct = (error as { code?: string } | undefined)?.code;
  const cause = (error as { cause?: { code?: string } } | undefined)?.cause?.code;
  const code = direct ?? cause;
  return code !== undefined && WRITE_CONFLICT_CODES.has(code);
}

function preserve(original: unknown, failures: string[]): unknown {
  if (failures.length === 0) return original;
  const base = original instanceof Error ? original : new Error(String(original));
  if (original instanceof HttpException) return original;
  return new Error(`${base.message} (compensação falhou: ${failures.join(', ')})`, { cause: base });
}

function toCardItem(row: CardRow): CreditCardItem {
  const theme = cardThemeSchema.safeParse(row.theme);
  if (!theme.success) throw new Error('cards: tema persistido fora do vocabulário');
  return {
    id: row.id,
    name: row.name,
    accountId: row.accountId,
    limitCents: assertSafeCents(row.limitCents),
    closingDay: row.closingDay,
    dueDay: row.dueDay,
    last4: row.last4,
    holderName: row.holderName,
    expiryMmAa: row.expiryMmAa,
    theme: theme.data,
    isDefault: row.isDefault,
  };
}

function toInvoiceItem(row: InvoiceRow): InvoiceItem {
  const status = invoiceStatusSchema.safeParse(row.status);
  if (!status.success) throw new Error('cards: status persistido fora do vocabulário');
  return {
    id: row.id,
    creditCardId: row.creditCardId,
    periodStart: row.periodStart,
    periodEnd: row.periodEnd,
    dueDate: row.dueDate,
    status: status.data,
    totalCents: centsFromDatabase(row.totalCents),
    paidCents: centsFromDatabase(row.paidCents),
    paidAt: row.paidAt ? row.paidAt.toJSON() : null,
  };
}

function toTransactionItem(row: TransactionRow) {
  const type = transactionTypeSchema.safeParse(row.type);
  if (!type.success) throw new Error('cards: tipo persistido fora do vocabulário');
  return {
    id: row.id,
    accountId: row.accountId,
    invoiceId: row.invoiceId,
    categoryId: row.categoryId,
    installmentPlanId: row.installmentPlanId,
    installmentNumber: row.installmentNumber,
    amountCents: assertSafeCents(row.amountCents),
    type: type.data,
    description: row.description,
    date: row.date,
    isTransfer: row.isTransfer,
  };
}

/**
 * Borda `cards` (ADR-001): dono SOMENTE de `Principal.sub` validado como UUID;
 * cada operação abre UMA transação, executa `set_config('app.cliente_sub', …,
 * true)` nela e filtra `user_id` explicitamente. Regras RF03 em TypeScript:
 * total e quitação decididos no servidor, `paid_cents` imutável fora da
 * liquidação, transferência única e compensação checada sem função de dono do
 * legado: identidade vem só de `Principal.sub`.
 */
@Injectable()
export class CardsService {
  constructor(
    @InjectDrizzle('CLIENTE_DB')
    private readonly db: NodePgDatabase,
  ) {}

  async listCards(ownerSub: string): Promise<CreditCardItem[]> {
    const userId = this.owner(ownerSub, 'card-not-found');
    return this.run(userId, async (tx) => {
      const rows = await tx
        .select(CARD_COLUMNS)
        .from(creditCards)
        .where(eq(creditCards.userId, userId))
        .orderBy(asc(creditCards.name), asc(creditCards.id));
      return (rows as CardRow[]).map(toCardItem);
    });
  }

  async createCard(ownerSub: string, input: CreateCreditCardRequest): Promise<CreditCardItem> {
    return this.write(ownerSub, 'card-not-found', 'card-conflict', async (tx, userId) => {
      await this.assertAccount(tx, userId, input.accountId);
      const inserted = await tx
        .insert(creditCards)
        .values({
          userId,
          accountId: input.accountId,
          name: input.name,
          limitCents: assertSafeCents(input.limitCents),
          closingDay: input.closingDay,
          dueDay: input.dueDay,
          last4: input.last4 ?? null,
          holderName: input.holderName ?? null,
          expiryMmAa: input.expiryMmAa ?? null,
          theme: input.theme ?? 'platinum',
          isDefault: false,
        })
        .returning(CARD_COLUMNS);
      return toCardItem(inserted[0] as CardRow);
    });
  }

  async updateCard(
    ownerSub: string,
    cardId: string,
    patch: UpdateCreditCardRequest,
  ): Promise<CreditCardItem> {
    return this.write(ownerSub, 'card-not-found', 'card-conflict', async (tx, userId) => {
      const id = this.requireUuid(cardId, 'card-not-found');
      await this.lockCard(tx, userId, id);
      // `brand` é view-only e nunca persiste (modelo legado credit-card.ts:113).
      const { brand: _brand, ...rest } = patch;
      void _brand;
      const values: Partial<CardRow> = {};
      if (rest.name !== undefined) values.name = rest.name;
      if (rest.accountId !== undefined) {
        await this.assertAccount(tx, userId, rest.accountId);
        values.accountId = rest.accountId;
      }
      if (rest.limitCents !== undefined) values.limitCents = assertSafeCents(rest.limitCents);
      if (rest.closingDay !== undefined) values.closingDay = rest.closingDay;
      if (rest.dueDay !== undefined) values.dueDay = rest.dueDay;
      if (rest.last4 !== undefined) values.last4 = rest.last4;
      if (rest.holderName !== undefined) values.holderName = rest.holderName;
      if (rest.expiryMmAa !== undefined) values.expiryMmAa = rest.expiryMmAa;
      if (rest.theme !== undefined) values.theme = rest.theme;

      if (Object.keys(values).length === 0) {
        const current = await this.lockCard(tx, userId, id);
        return toCardItem(current as CardRow);
      }
      const updated = await tx
        .update(creditCards)
        .set(values)
        .where(and(eq(creditCards.id, id), eq(creditCards.userId, userId)))
        .returning(CARD_COLUMNS);
      if (updated.length === 0) named('card-not-found', 404);
      return toCardItem(updated[0] as CardRow);
    });
  }

  async removeCard(ownerSub: string, cardId: string): Promise<void> {
    await this.write(ownerSub, 'card-not-found', 'card-conflict', async (tx, userId) => {
      const id = this.requireUuid(cardId, 'card-not-found');
      await this.lockCard(tx, userId, id);
      const history = await tx
        .select({ id: cardTransactions.id })
        .from(cardTransactions)
        .innerJoin(invoices, eq(cardTransactions.invoiceId, invoices.id))
        .where(and(eq(cardTransactions.userId, userId), eq(invoices.creditCardId, id)))
        .limit(1);
      if (history.length > 0) named('card-has-history', 409);
      const removed = await tx
        .delete(creditCards)
        .where(and(eq(creditCards.id, id), eq(creditCards.userId, userId)))
        .returning({ id: creditCards.id });
      if (removed.length === 0) named('card-not-found', 404);
    });
  }

  async setDefaultCard(ownerSub: string, cardId: string): Promise<void> {
    await this.write(ownerSub, 'card-not-found', 'card-conflict', async (tx, userId) => {
      const id = this.requireUuid(cardId, 'card-not-found');
      await this.lockCard(tx, userId, id);
      await tx
        .update(creditCards)
        .set({ isDefault: false })
        .where(
          and(
            eq(creditCards.userId, userId),
            eq(creditCards.isDefault, true),
            ne(creditCards.id, id),
          ),
        );
      await tx
        .update(creditCards)
        .set({ isDefault: true })
        .where(and(eq(creditCards.id, id), eq(creditCards.userId, userId)));
    });
  }

  async listInvoices(ownerSub: string, query: ListInvoicesQuery): Promise<InvoiceItem[]> {
    const userId = this.owner(ownerSub, 'invoice-not-found');
    return this.run(userId, async (tx) => {
      const rows = await tx
        .select(INVOICE_COLUMNS)
        .from(invoices)
        .where(
          query.cardId
            ? and(eq(invoices.userId, userId), eq(invoices.creditCardId, query.cardId))
            : eq(invoices.userId, userId),
        )
        .orderBy(desc(invoices.periodStart), asc(invoices.id));
      return (rows as InvoiceRow[]).map(toInvoiceItem);
    });
  }

  async createInvoice(ownerSub: string, input: CreateInvoiceRequest): Promise<InvoiceItem> {
    return this.write(ownerSub, 'card-not-found', 'invoice-conflict', async (tx, userId) => {
      const card = await tx
        .select({ id: creditCards.id })
        .from(creditCards)
        .where(and(eq(creditCards.id, input.creditCardId), eq(creditCards.userId, userId)))
        .limit(1);
      if (card.length === 0) {
        const foreign = await tx
          .select({ id: creditCards.id })
          .from(creditCards)
          .where(eq(creditCards.id, input.creditCardId))
          .limit(1);
        if (foreign.length > 0) named('invoice-tenant-mismatch', 409);
        named('card-not-found', 404);
      }
      // INSERT de seis colunas: total/pago/carimbo não são aceitos do cliente.
      const inserted = await tx
        .insert(invoices)
        .values({
          userId,
          creditCardId: input.creditCardId,
          periodStart: input.periodStart,
          periodEnd: input.periodEnd,
          dueDate: input.dueDate,
          status: 'open',
        })
        .returning(INVOICE_COLUMNS);
      return toInvoiceItem(inserted[0] as InvoiceRow);
    });
  }

  async recalcInvoiceTotal(ownerSub: string, invoiceId: string): Promise<number> {
    return this.write(ownerSub, 'invoice-not-found', 'invoice-conflict', async (tx, userId) => {
      const id = this.requireUuid(invoiceId, 'invoice-not-found');
      return this.recalc(tx, userId, id);
    });
  }

  async reopenInvoice(ownerSub: string, invoiceId: string): Promise<InvoiceItem> {
    return this.write(ownerSub, 'invoice-not-found', 'invoice-conflict', async (tx, userId) => {
      const id = this.requireUuid(invoiceId, 'invoice-not-found');
      const current = await this.lockInvoice(tx, userId, id);
      const status = invoiceStatusSchema.parse(current.status);
      try {
        assertInvoiceTransition(status, 'open');
      } catch {
        named('invoice-paid-locked', 409);
      }
      const updated = await tx
        .update(invoices)
        .set({ status: 'open' })
        .where(and(eq(invoices.id, id), eq(invoices.userId, userId)))
        .returning(INVOICE_COLUMNS);
      return toInvoiceItem(updated[0] as InvoiceRow);
    });
  }

  /** RF-04 — valor no servidor, UMA transferência e quitação no mesmo commit. */
  async payInvoice(
    ownerSub: string,
    invoiceId: string,
    input: PayInvoiceRequest,
  ): Promise<{ invoiceId: string; transferId: string }> {
    // Dono primeiro: `sub` inválido é 404 fixo mesmo com data futura (NFR-02).
    this.owner(ownerSub, 'invoice-not-found');
    // Fail-fast: liquidação futura não entra em `date <= asOf` e sumiria do saldo.
    if (input.date > todayLocalISO()) {
      throw new BadRequestException('date: liquidação futura não é aceita');
    }
    return this.write(ownerSub, 'invoice-not-found', 'invoice-conflict', async (tx, userId) => {
      const id = this.requireUuid(invoiceId, 'invoice-not-found');
      const invoice = await this.lockInvoice(tx, userId, id);
      const status = invoiceStatusSchema.parse(invoice.status);
      if (status === 'paid') named('invoice-already-paid', 409);

      const amount = Math.max(centsFromDatabase(invoice.totalCents) - centsFromDatabase(invoice.paidCents), 0);
      if (amount === 0) named('invoice-nothing-to-pay', 409);

      const accountId = this.requireUuid(input.accountId, 'account-not-found');
      const initial = await this.lockCashAccount(tx, userId, accountId);

      const inserted = await tx
        .insert(cardTransactions)
        .values({
          userId,
          accountId,
          invoiceId: id,
          categoryId: null,
          installmentPlanId: null,
          installmentNumber: null,
          amountCents: amount,
          type: 'expense',
          description: 'Quitacao de fatura',
          date: input.date,
          isTransfer: true,
        })
        .returning({ id: cardTransactions.id });
      if (inserted.length !== 1) throw new Error('cards: transferência única não escrita');

      try {
        assertInvoiceTransition(status, 'paid');
      } catch {
        named('invoice-paid-locked', 409);
      }
      await tx
        .update(invoices)
        .set({ status: 'paid', paidCents: invoice.totalCents, paidAt: new Date() })
        .where(and(eq(invoices.id, id), eq(invoices.userId, userId)));
      // Saldo SEMPRE derivado: a quitação entra no CASE uma única vez.
      await recalcAccountBalances(tx, userId, [accountId], utcToday(), initial);

      return { invoiceId: id, transferId: inserted[0]!.id };
    });
  }

  async createPurchase(ownerSub: string, input: CardPurchaseRequest) {
    return this.write(ownerSub, 'card-not-found', 'invoice-conflict', async (tx, userId) => {
      const cardId = this.requireUuid(input.cardId, 'card-not-found');
      const card = await this.cardFor(tx, userId, cardId);
      // Categoria é validada ANTES de provisionar fatura (erro distinto).
      if (input.categoryId) await this.assertCategory(tx, userId, input.categoryId);

      let invoiceId: string;
      if (input.targetInvoiceId) {
        const targetId = this.requireUuid(input.targetInvoiceId, 'invoice-not-found');
        const target = await this.invoiceFor(tx, userId, targetId);
        if (target.creditCardId !== cardId) named('invoice-card-mismatch', 409);
        if (invoiceStatusSchema.parse(target.status) === 'paid') named('purchase-invoice-paid', 409);
        invoiceId = target.id;
      } else {
        const cycle = routeInvoiceCycle(
          localDateOrDefault(input.date),
          card.closingDay,
          card.dueDay,
        );
        const provisioned = await this.ensureInvoice(tx, userId, cardId, cycle);
        if (invoiceStatusSchema.parse(provisioned.status) === 'paid') {
          named('invoice-paid-locked', 409);
        }
        invoiceId = provisioned.id;
      }

      const inserted = await tx
        .insert(cardTransactions)
        .values({
          userId,
          accountId: card.accountId,
          invoiceId,
          categoryId: input.categoryId ?? null,
          installmentPlanId: null,
          installmentNumber: null,
          amountCents: assertSafeCents(input.totalCents),
          type: 'expense',
          description: this.description(input.description, input.competenceNote),
          date: localDateOrDefault(input.date),
          isTransfer: false,
        })
        .returning(TRANSACTION_COLUMNS);

      // Savepoint: se o recalc falhar, a linha ainda está visível para a
      // compensação explícita; o rollback externo continua sendo a última barreira.
      try {
        await tx.transaction(async (sub) => {
          await this.recalc(sub as Tx, userId, invoiceId);
          await this.deriveCashBalance(sub as Tx, userId, card.accountId);
        });
      } catch (error) {
        const failures: string[] = [];
        const undone = await tx
          .delete(cardTransactions)
          .where(and(eq(cardTransactions.id, inserted[0]!.id), eq(cardTransactions.userId, userId)))
          .returning({ id: cardTransactions.id });
        if (undone.length !== 1) failures.push('transactions');
        throw preserve(error, failures);
      }
      return toTransactionItem(inserted[0] as TransactionRow);
    });
  }

  async createInstallments(ownerSub: string, input: InstallmentsRequest) {
    return this.write(ownerSub, 'card-not-found', 'invoice-conflict', async (tx, userId) => {
      const cardId = this.requireUuid(input.cardId, 'card-not-found');
      const card = await this.cardFor(tx, userId, cardId);
      if (input.categoryId) await this.assertCategory(tx, userId, input.categoryId);
      const schedule = splitInstallmentsExact(input.totalCents, input.count);
      const firstDate = localDateOrDefault(input.firstDate);

      const plan = await tx
        .insert(installmentPlans)
        .values({
          userId,
          description: input.description.trim(),
          totalAmountCents: assertSafeCents(input.totalCents),
          totalInstallments: input.count,
        })
        .returning({ id: installmentPlans.id });

      const rows: TransactionRow[] = [];
      const insertedIds: string[] = [];
      try {
        for (let index = 0; index < schedule.length; index += 1) {
          const date = addMonthsLocalISO(firstDate, index);
          const cycle = routeInvoiceCycle(date, card.closingDay, card.dueDay);
          // Savepoint por parcela: a que falha não deixa linha; as anteriores
          // continuam visíveis para a compensação explícita (linhas → plano).
          const saved = await tx.transaction(async (sub) => {
            const scoped = sub as Tx;
            const provisioned = await this.ensureInvoice(scoped, userId, cardId, cycle);
            if (invoiceStatusSchema.parse(provisioned.status) === 'paid') {
              named('invoice-paid-locked', 409);
            }
            const inserted = await scoped
              .insert(cardTransactions)
              .values({
                userId,
                accountId: card.accountId,
                invoiceId: provisioned.id,
                categoryId: input.categoryId ?? null,
                installmentPlanId: plan[0]!.id,
                installmentNumber: index + 1,
                amountCents: schedule[index]!,
                type: 'expense',
                description: this.description(
                  `${input.description.trim()} ${index + 1}/${schedule.length}`,
                  input.competenceNote,
                ),
                date,
                isTransfer: false,
              })
              .returning(TRANSACTION_COLUMNS);
            await this.recalc(scoped, userId, provisioned.id);
            await this.deriveCashBalance(scoped, userId, card.accountId);
            return inserted[0] as TransactionRow;
          });
          rows.push(saved);
          insertedIds.push(saved.id);
        }
      } catch (error) {
        const failures: string[] = [];
        if (insertedIds.length > 0) {
          const undone = await tx
            .delete(cardTransactions)
            .where(and(eq(cardTransactions.userId, userId), inArray(cardTransactions.id, insertedIds)))
            .returning({ id: cardTransactions.id });
          if (undone.length !== insertedIds.length) failures.push('transactions');
        }
        const removedPlan = await tx
          .delete(installmentPlans)
          .where(and(eq(installmentPlans.id, plan[0]!.id), eq(installmentPlans.userId, userId)))
          .returning({ id: installmentPlans.id });
        if (removedPlan.length !== 1) failures.push('plan-has-history');
        throw preserve(error, failures);
      }
      return { planId: plan[0]!.id, rows: rows.map(toTransactionItem) };
    });
  }

  private description(text: string, note?: string): string {
    const trimmed = text.trim();
    return note?.trim() ? `${trimmed} · ${note.trim()}` : trimmed;
  }

  /** Provisão `select → insert → 23505 → re-select`, nunca upsert. */
  private async ensureInvoice(
    tx: Tx,
    userId: string,
    cardId: string,
    cycle: { periodStart: string; periodEnd: string; dueDate: string },
  ): Promise<InvoiceRow> {
    const find = async (): Promise<InvoiceRow | undefined> => {
      const rows = await tx
        .select(INVOICE_COLUMNS)
        .from(invoices)
        .where(
          and(
            eq(invoices.userId, userId),
            eq(invoices.creditCardId, cardId),
            eq(invoices.periodStart, cycle.periodStart),
          ),
        )
        .limit(1);
      return rows[0] as InvoiceRow | undefined;
    };
    const existing = await find();
    if (existing) return existing;
    try {
      // Savepoint: o 23505 aborta só a tentativa de INSERT; sem ele a própria
      // transação ficaria abortada e o re-select da vencedora falharia.
      return await tx.transaction(async (sub) => {
        const inserted = await (sub as Tx)
          .insert(invoices)
          .values({
            userId,
            creditCardId: cardId,
            periodStart: cycle.periodStart,
            periodEnd: cycle.periodEnd,
            dueDate: cycle.dueDate,
            status: 'open',
          })
          .returning(INVOICE_COLUMNS);
        return inserted[0] as InvoiceRow;
      });
    } catch (error) {
      const code = (error as { code?: string } | undefined)?.code ??
        (error as { cause?: { code?: string } } | undefined)?.cause?.code;
      if (code !== '23505') throw error;
      const winner = await find();
      if (!winner) throw error;
      return winner;
    }
  }

  /** `total_cents` = soma de não-transferências da fatura do dono. */
  private async recalc(tx: Tx, userId: string, invoiceId: string): Promise<number> {
    const current = await this.lockInvoice(tx, userId, invoiceId);
    if (invoiceStatusSchema.parse(current.status) === 'paid') named('invoice-paid-locked', 409);
    const summed = await tx
      .select({ value: sql<string>`coalesce(sum(${cardTransactions.amountCents}), 0)::bigint` })
      .from(cardTransactions)
      .where(
        and(
          eq(cardTransactions.userId, userId),
          eq(cardTransactions.invoiceId, invoiceId),
          eq(cardTransactions.isTransfer, false),
        ),
      );
    const total = centsFromDatabase(summed[0]?.value);
    await tx
      .update(invoices)
      .set({ totalCents: total })
      .where(and(eq(invoices.id, invoiceId), eq(invoices.userId, userId)));
    return total;
  }

  private async lockInvoice(tx: Tx, userId: string, id: string): Promise<InvoiceRow> {
    const rows = await tx
      .select(INVOICE_COLUMNS)
      .from(invoices)
      .where(and(eq(invoices.id, id), eq(invoices.userId, userId)))
      .limit(1)
      .for('update');
    if (rows.length === 0) named('invoice-not-found', 404);
    return rows[0] as InvoiceRow;
  }

  private async invoiceFor(tx: Tx, userId: string, id: string): Promise<InvoiceRow> {
    const rows = await tx
      .select(INVOICE_COLUMNS)
      .from(invoices)
      .where(and(eq(invoices.id, id), eq(invoices.userId, userId)))
      .limit(1);
    if (rows.length === 0) named('invoice-not-found', 404);
    return rows[0] as InvoiceRow;
  }

  private async cardFor(tx: Tx, userId: string, id: string): Promise<CardRow> {
    const rows = await tx
      .select(CARD_COLUMNS)
      .from(creditCards)
      .where(and(eq(creditCards.id, id), eq(creditCards.userId, userId)))
      .limit(1);
    if (rows.length === 0) named('card-not-found', 404);
    return rows[0] as CardRow;
  }

  private async lockCard(tx: Tx, userId: string, id: string): Promise<CardRow> {
    const rows = await tx
      .select(CARD_COLUMNS)
      .from(creditCards)
      .where(and(eq(creditCards.id, id), eq(creditCards.userId, userId)))
      .limit(1)
      .for('update');
    if (rows.length === 0) named('card-not-found', 404);
    return rows[0] as CardRow;
  }

  /** Mesma lock determinística do módulo `transactions`, com erro nomeado cards. */
  private async lockCashAccount(
    tx: Tx,
    userId: string,
    accountId: string,
  ): Promise<Map<string, number>> {
    try {
      return await lockAccountsForBalance(tx, userId, [accountId]);
    } catch (error) {
      if (error instanceof NotFoundException) named('account-not-found', 404);
      throw error;
    }
  }

  /** Escrita de saldo por compra/parcela também passa pela fórmula única. */
  private async deriveCashBalance(tx: Tx, userId: string, accountId: string): Promise<void> {
    const initial = await this.lockCashAccount(tx, userId, accountId);
    await recalcAccountBalances(tx, userId, [accountId], utcToday(), initial);
  }

  private async assertAccount(tx: Tx, userId: string, accountId: string): Promise<void> {
    const rows = await tx
      .select({ id: accounts.id })
      .from(accounts)
      .where(and(eq(accounts.id, accountId), eq(accounts.userId, userId)))
      .limit(1);
    if (rows.length === 0) named('account-not-found', 404);
  }

  private async assertCategory(tx: Tx, userId: string, categoryId: string): Promise<void> {
    const rows = await tx
      .select({ id: categories.id })
      .from(categories)
      .where(and(eq(categories.id, categoryId), eq(categories.userId, userId)))
      .limit(1);
    if (rows.length === 0) named('category-tenant-mismatch', 409);
  }

  private async run<T>(userId: string, work: (tx: Tx, userId: string) => Promise<T>): Promise<T> {
    return this.db.transaction(async (tx) => {
      await this.setOwner(tx, userId);
      return work(tx, userId);
    });
  }

  private async write<T>(
    ownerSub: string,
    missing: CardsError,
    conflict: CardsError,
    work: (tx: Tx, userId: string) => Promise<T>,
  ): Promise<T> {
    const userId = this.owner(ownerSub, missing);
    try {
      return await this.run(userId, work);
    } catch (error) {
      if (isWriteConflict(error)) named(conflict, 409);
      throw error;
    }
  }

  private async setOwner(tx: Tx, userId: string): Promise<void> {
    await tx.execute(sql`SELECT set_config('app.cliente_sub', ${userId}, true)`);
  }

  /** `Principal.sub` é string; `user_id` é uuid. Não-UUID fecha em 404 fixo. */
  private owner(ownerSub: string, missing: CardsError): string {
    const parsed = UUID.safeParse(ownerSub);
    if (!parsed.success) named(missing, 404);
    return parsed.data;
  }

  private requireUuid(value: string, missing: CardsError): string {
    const parsed = UUID.safeParse(value);
    if (!parsed.success) named(missing, 404);
    return parsed.data;
  }
}
