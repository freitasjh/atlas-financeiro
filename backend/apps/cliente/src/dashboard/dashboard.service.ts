import { Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, desc, eq, gt, gte, lte, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { z } from 'zod';
import type {
  DashboardKpisResponse,
  MtdWindow,
  MonthlySeriesPoint,
  TopCategory,
} from '@shared/v1';
import { accounts } from '../accounts/accounts.schema';
import { utcToday } from '../transactions/transactions.service';
import { transactions } from '../transactions/transactions.schema';

const UUID = z.uuid();
/** Rótulo fixo: nenhum sub, id, SQL ou valor monetário é devolvido. */
export const DASHBOARD_KPIS_UNAVAILABLE = 'dashboard-kpis-unavailable';
const SERIES_MONTHS = 12;
const FORECAST_DAYS = 30;

type Tx = Parameters<Parameters<NodePgDatabase['transaction']>[0]>[0];
interface Cents {
  expense: number;
  income: number;
}

function day(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function addDays(value: string, count: number): string {
  const date = new Date(`${value}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + count);
  return day(date);
}

function monthStart(value: string): string {
  return `${value.slice(0, 7)}-01`;
}

function shiftMonths(value: string, count: number): string {
  const date = new Date(`${value}T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + count);
  return day(date);
}

function monthEndOf(value: string): string {
  return addDays(shiftMonths(value, 1), -1);
}

function earlier(a: string, b: string): string {
  return a < b ? a : b;
}

/**
 * Borda `dashboard` (ADR-001): dono SOMENTE de `Principal.sub` validado como
 * UUID (não-UUID ⇒ 404 fixo); uma transação de leitura com
 * `set_config('app.cliente_sub', ..., true)` e `user_id` explícito em toda
 * agregação. Datas UTC/civil do gravador (D-03), sem conversão de fuso.
 */
@Injectable()
export class DashboardService {
  constructor(
    @InjectDrizzle('CLIENTE_DB')
    private readonly db: NodePgDatabase,
  ) {}

  /** `SUM(bigint)` volta como string; fora da faixa segura falha alto. */
  centsFromDatabase(value: string | number | null | undefined): number {
    const parsed = typeof value === 'number' ? value : Number(value ?? 0);
    if (!Number.isSafeInteger(parsed)) {
      throw new Error('dashboard: valor monetário fora da faixa inteira segura');
    }
    return parsed;
  }

  /** K5: soma inteira segura; estouro falha alto, nunca arredonda (RN01). */
  projectedBalanceCents(k1: number, forecast: Cents): number {
    return this.centsFromDatabase(k1 + forecast.income - forecast.expense);
  }

  async getKpis(ownerSub: string): Promise<DashboardKpisResponse> {
    const userId = this.owner(ownerSub);
    // Falha de leitura é 503 fail-closed; o 404 do dono não-UUID já saiu acima.
    try {
      return await this.db.transaction(async (tx) => {
        await this.setOwner(tx, userId);

        const asOf = utcToday();
        const month = monthStart(asOf);
        const monthEnd = monthEndOf(month);
        const currentDays = Number(asOf.slice(8, 10));
        const previousStart = shiftMonths(month, -1);
        const previousEnd = earlier(addDays(previousStart, currentDays - 1), addDays(month, -1));

        const [balance] = await tx
          .select({
            total: sql<string>`coalesce(sum(${accounts.currentBalanceCents}), 0)`,
          })
          .from(accounts)
          .where(eq(accounts.userId, userId));
        const k1 = this.centsFromDatabase(balance?.total);

        const current = await this.realized(tx, userId, month, asOf);
        const previous = await this.realized(tx, userId, previousStart, previousEnd);
        const forecast = await this.forecast(tx, userId, asOf);
        const series = await this.series(tx, userId, shiftMonths(month, -(SERIES_MONTHS - 1)), monthEnd);
        const topCategories = await this.topCategories(tx, userId, month, asOf);
        const hasAnyData = await this.hasAnyData(tx, userId);

        const mtdCurrent: MtdWindow = {
          from: month,
          to: asOf,
          k2_realized_expense_cents: current.expense,
          k3_realized_income_cents: current.income,
        };
        const mtdPrevious: MtdWindow = {
          from: previousStart,
          to: previousEnd,
          k2_realized_expense_cents: previous.expense,
          k3_realized_income_cents: previous.income,
        };

        return {
          month,
          as_of: asOf,
          k1_liquidity_cents: k1,
          k2_realized_expense_cents: current.expense,
          k3_realized_income_cents: current.income,
          // Janela aberta à esquerda; sem filtro de transferência e sem faturas.
          k5_projected_balance_cents: this.projectedBalanceCents(k1, forecast),
          mtd_current: mtdCurrent,
          mtd_previous: mtdPrevious,
          monthlySeries: series,
          topCategories,
          hasAnyData,
        };
      });
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      throw new ServiceUnavailableException(DASHBOARD_KPIS_UNAVAILABLE);
    }
  }

  /** RN04/BG-57: transferências fora e direção por `type`. */
  private async realized(tx: Tx, userId: string, from: string, to: string): Promise<Cents> {
    const [row] = await tx
      .select({
        expense: sql<string>`coalesce(sum(${transactions.amountCents}) filter (where ${transactions.type} = 'expense'), 0)`,
        income: sql<string>`coalesce(sum(${transactions.amountCents}) filter (where ${transactions.type} = 'income'), 0)`,
      })
      .from(transactions)
      .where(
        and(
          eq(transactions.userId, userId),
          eq(transactions.isTransfer, false),
          gte(transactions.date, from),
          lte(transactions.date, to),
        ),
      );
    return {
      expense: this.centsFromDatabase(row?.expense),
      income: this.centsFromDatabase(row?.income),
    };
  }

  /** Fórmula congelada: `(as_of, as_of+30]`, sem `is_transfer` e sem faturas. */
  private async forecast(tx: Tx, userId: string, asOf: string): Promise<Cents> {
    const [row] = await tx
      .select({
        expense: sql<string>`coalesce(sum(${transactions.amountCents}) filter (where ${transactions.type} = 'expense'), 0)`,
        income: sql<string>`coalesce(sum(${transactions.amountCents}) filter (where ${transactions.type} = 'income'), 0)`,
      })
      .from(transactions)
      .where(
        and(
          eq(transactions.userId, userId),
          gt(transactions.date, asOf),
          lte(transactions.date, addDays(asOf, FORECAST_DAYS)),
        ),
      );
    return {
      expense: this.centsFromDatabase(row?.expense),
      income: this.centsFromDatabase(row?.income),
    };
  }

  /** D-05: exatamente 12 pontos, meses vazios em zero, sem paginação. */
  private async series(
    tx: Tx,
    userId: string,
    firstMonth: string,
    lastDay: string,
  ): Promise<MonthlySeriesPoint[]> {
    const rows = await tx
      .select({
        month: sql<string>`to_char(${transactions.date}, 'YYYY-MM')`,
        incomeCents: sql<string>`coalesce(sum(${transactions.amountCents}) filter (where ${transactions.type} = 'income'), 0)`,
        expenseCents: sql<string>`coalesce(sum(${transactions.amountCents}) filter (where ${transactions.type} = 'expense'), 0)`,
      })
      .from(transactions)
      .where(
        and(
          eq(transactions.userId, userId),
          eq(transactions.isTransfer, false),
          gte(transactions.date, `${firstMonth.slice(0, 7)}-01`),
          lte(transactions.date, lastDay),
        ),
      )
      .groupBy(sql`to_char(${transactions.date}, 'YYYY-MM')`);

    const byMonth = new Map(
      rows.map((row) => [
        row.month,
        {
          incomeCents: this.centsFromDatabase(row.incomeCents),
          expenseCents: this.centsFromDatabase(row.expenseCents),
        },
      ]),
    );
    const first = `${firstMonth.slice(0, 7)}-01`;
    return Array.from({ length: SERIES_MONTHS }, (_, index) => {
      const month = shiftMonths(first, index).slice(0, 7);
      const values = byMonth.get(month) ?? { incomeCents: 0, expenseCents: 0 };
      return { month, ...values };
    });
  }

  /** Top 5 de gasto realizado do mês; bucket nulo explícito e desempate por id. */
  private async topCategories(
    tx: Tx,
    userId: string,
    month: string,
    asOf: string,
  ): Promise<TopCategory[]> {
    const rows = await tx
      .select({
        categoryId: transactions.categoryId,
        totalCents: sql<string>`sum(${transactions.amountCents})`,
      })
      .from(transactions)
      .where(
        and(
          eq(transactions.userId, userId),
          eq(transactions.isTransfer, false),
          eq(transactions.type, 'expense'),
          gte(transactions.date, month),
          lte(transactions.date, asOf),
        ),
      )
      .groupBy(transactions.categoryId)
      .orderBy(desc(sql`sum(${transactions.amountCents})`), asc(transactions.categoryId))
      .limit(5);
    return rows.map((row) => ({
      categoryId: row.categoryId,
      totalCents: this.centsFromDatabase(row.totalCents),
    }));
  }

  /** `hasAnyData` substitui contagens: existe qualquer conta ou transação. */
  private async hasAnyData(tx: Tx, userId: string): Promise<boolean> {
    const ownedAccounts = await tx
      .select({ id: accounts.id })
      .from(accounts)
      .where(eq(accounts.userId, userId))
      .limit(1);
    if (ownedAccounts.length > 0) return true;
    const ownedTransactions = await tx
      .select({ id: transactions.id })
      .from(transactions)
      .where(eq(transactions.userId, userId))
      .limit(1);
    return ownedTransactions.length > 0;
  }

  private async setOwner(tx: Tx, userId: string): Promise<void> {
    await tx.execute(sql`SELECT set_config('app.cliente_sub', ${userId}, true)`);
  }

  /** `Principal.sub` é string; `user_id` é uuid. Não-UUID fecha em 404 fixo. */
  private owner(ownerSub: string): string {
    const parsed = UUID.safeParse(ownerSub);
    if (!parsed.success) throw new NotFoundException(DASHBOARD_KPIS_UNAVAILABLE);
    return parsed.data;
  }
}
