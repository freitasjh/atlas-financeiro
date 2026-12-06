import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, eq, gte, isNotNull, lt, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { z } from 'zod';
import { budgetConflictEnvelope } from '@shared/v1';
import type {
  BudgetItem,
  BudgetListItem,
  CreateBudgetRequest,
  UpdateBudgetRequest,
} from '@shared/v1';
import { categories } from '../categories/categories.schema';
import { transactions } from '../transactions/transactions.schema';
import { budgets } from './budgets.schema';

const UUID = z.uuid();
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])-01$/;
const MAX_CAUSE_DEPTH = 16;

/** Rótulos fixos de falha — sem id, sem eco, sem PII (padrão categories). */
export const BUDGET_NOT_FOUND = 'budget-not-found';
export const CATEGORY_NOT_FOUND = 'category-not-found';
export const INVALID_MONTH = 'invalid-month';
export const INVALID_LIMIT = 'invalid-limit';
export const BUDGET_CONFLICT = 'budget-conflict';

type Tx = Parameters<Parameters<NodePgDatabase['transaction']>[0]>[0];

interface BudgetRowShape {
  id: string;
  categoryId: string;
  month: string;
  limitCents: number;
}

const ROW_COLUMNS = {
  id: budgets.id,
  categoryId: budgets.categoryId,
  month: budgets.month,
  limitCents: budgets.limitCents,
} as const;

/** Janela [mês, próximo mês), com virada de dezembro (model/budget.ts:33-38). */
export function monthRange(month: string): { start: string; end: string } {
  const [year, value] = month.split('-').map(Number) as [number, number];
  const next = value === 12 ? { year: year + 1, month: 1 } : { year, month: value + 1 };
  const pad = (part: number): string => String(part).padStart(2, '0');
  return { start: month, end: `${next.year}-${pad(next.month)}-01` };
}

/** CHECK dia 01 também na borda; erro nomeia o campo para o envelope 400. */
export function assertMonth(month: string): string {
  if (typeof month !== 'string' || !MONTH_RE.test(month)) {
    throw new BadRequestException(`month: ${INVALID_MONTH}`);
  }
  return month;
}

/** `limit_cents >= 0` no banco é rede de segurança; a UX exige inteiro positivo. */
export function assertLimit(limitCents: number): number {
  if (!Number.isSafeInteger(limitCents) || limitCents <= 0) {
    throw new BadRequestException(`limitCents: ${INVALID_LIMIT}`);
  }
  return limitCents;
}

/**
 * D-05 — `23505` é SQLSTATE (PostgreSQL Appendix A, 2026-12-05), não texto.
 * Drizzle embrulha o erro do driver em `cause`: varredura recursiva com limite
 * de profundidade e proteção contra ciclo, como no módulo `ofx`. A captura só
 * acontece nos INSERT/UPDATE de `cliente.budgets`; um erro com relação explícita
 * de outra tabela não é transformado em conflito de orçamento.
 */
export function isBudgetUniqueViolation(
  error: unknown,
  depth = 0,
  seen = new WeakSet<object>(),
): boolean {
  if (depth > MAX_CAUSE_DEPTH || error === null || typeof error !== 'object') return false;
  if (seen.has(error)) return false;
  seen.add(error);
  if ((error as { code?: unknown }).code === '23505') {
    const relation = (error as { table?: unknown; relation?: unknown }).table ??
      (error as { relation?: unknown }).relation;
    return (
      relation === undefined ||
      relation === 'budgets' ||
      relation === 'cliente.budgets'
    );
  }
  const cause = (error as { cause?: unknown }).cause;
  return cause !== undefined && isBudgetUniqueViolation(cause, depth + 1, seen);
}

function conflict(): ConflictException {
  return new ConflictException(
    budgetConflictEnvelope.parse({ version: 'v1', error: BUDGET_CONFLICT }),
  );
}

function toItem(row: BudgetRowShape): BudgetItem {
  return {
    id: row.id,
    categoryId: row.categoryId,
    month: row.month,
    limitCents: row.limitCents,
  };
}

/**
 * Borda `budgets` (ADR-001 D-02..D-06). Dono exclusivamente de `Principal.sub`
 * via AuthGuard, validado como UUID antes de qualquer query. Cada caso de uso
 * abre uma transação, define `app.cliente_sub` nela e filtra `user_id` em toda
 * leitura/escrita. `spentCents` é calculado só aqui, em 1 query por carregamento.
 */
@Injectable()
export class BudgetsService {
  constructor(
    @InjectDrizzle('CLIENTE_DB')
    private readonly db: NodePgDatabase,
  ) {}

  async list(ownerSub: string, month: string): Promise<BudgetListItem[]> {
    const userId = this.owner(ownerSub);
    const canonical = assertMonth(month);
    const { start, end } = monthRange(canonical);
    return this.db.transaction(async (tx) => {
      await this.setOwner(tx, userId);
      const rows = await tx
        .select(ROW_COLUMNS)
        .from(budgets)
        .where(and(eq(budgets.userId, userId), eq(budgets.month, canonical)))
        .orderBy(asc(budgets.categoryId));
      const spending = await this.spendingByCategory(tx, userId, start, end);
      return rows.map((row) => ({
        ...toItem(row),
        spentCents: spending.get(row.categoryId) ?? 0,
      }));
    });
  }

  async create(ownerSub: string, input: CreateBudgetRequest): Promise<BudgetItem> {
    const userId = this.owner(ownerSub);
    const month = assertMonth(input.month);
    const limitCents = assertLimit(input.limitCents);
    const categoryId = this.categoryId(input.categoryId);
    return this.db.transaction(async (tx) => {
      await this.setOwner(tx, userId);
      // FK sozinha não acopla dono: a posse da categoria é checada antes do INSERT.
      await this.assertCategory(tx, userId, categoryId);
      try {
        const inserted = await tx
          .insert(budgets)
          .values({ userId, categoryId, month, limitCents })
          .returning(ROW_COLUMNS);
        return toItem(inserted[0] as BudgetRowShape);
      } catch (error) {
        if (isBudgetUniqueViolation(error)) throw conflict();
        throw error;
      }
    });
  }

  async update(
    ownerSub: string,
    budgetId: string,
    patch: UpdateBudgetRequest,
  ): Promise<BudgetItem> {
    const userId = this.owner(ownerSub);
    const id = this.budgetId(budgetId);
    const values: { month?: string; limitCents?: number } = {};
    if (patch.month !== undefined) values.month = assertMonth(patch.month);
    if (patch.limitCents !== undefined) values.limitCents = assertLimit(patch.limitCents);

    return this.db.transaction(async (tx) => {
      await this.setOwner(tx, userId);
      await this.assertBudget(tx, userId, id);
      try {
        const updated = await tx
          .update(budgets)
          .set(values)
          .where(and(eq(budgets.id, id), eq(budgets.userId, userId)))
          .returning(ROW_COLUMNS);
        if (updated.length === 0) throw new NotFoundException(BUDGET_NOT_FOUND);
        return toItem(updated[0] as BudgetRowShape);
      } catch (error) {
        if (isBudgetUniqueViolation(error)) throw conflict();
        throw error;
      }
    });
  }

  async delete(ownerSub: string, budgetId: string): Promise<void> {
    const userId = this.owner(ownerSub);
    const id = this.budgetId(budgetId);
    await this.db.transaction(async (tx) => {
      await this.setOwner(tx, userId);
      const removed = await tx
        .delete(budgets)
        .where(and(eq(budgets.id, id), eq(budgets.userId, userId)))
        .returning({ id: budgets.id });
      if (removed.length === 0) throw new NotFoundException(BUDGET_NOT_FOUND);
    });
  }

  /** `Principal.sub` é string; `user_id` é uuid. Não-UUID falha fechado em 404. */
  private owner(ownerSub: string): string {
    const parsed = UUID.safeParse(ownerSub);
    if (!parsed.success) throw new NotFoundException(BUDGET_NOT_FOUND);
    return parsed.data;
  }

  private categoryId(value: string): string {
    const parsed = UUID.safeParse(value);
    if (!parsed.success) throw new NotFoundException(CATEGORY_NOT_FOUND);
    return parsed.data;
  }

  private budgetId(value: string): string {
    const parsed = UUID.safeParse(value);
    if (!parsed.success) throw new NotFoundException(BUDGET_NOT_FOUND);
    return parsed.data;
  }

  private async setOwner(tx: Tx, userId: string): Promise<void> {
    await tx.execute(sql`SELECT set_config('app.cliente_sub', ${userId}, true)`);
  }

  private async assertCategory(tx: Tx, userId: string, categoryId: string): Promise<void> {
    const rows = await tx
      .select({ id: categories.id })
      .from(categories)
      .where(and(eq(categories.id, categoryId), eq(categories.userId, userId)))
      .limit(1);
    if (rows.length === 0) throw new NotFoundException(CATEGORY_NOT_FOUND);
  }

  private async assertBudget(tx: Tx, userId: string, id: string): Promise<void> {
    const rows = await tx
      .select({ id: budgets.id })
      .from(budgets)
      .where(and(eq(budgets.id, id), eq(budgets.userId, userId)))
      .limit(1);
    if (rows.length === 0) throw new NotFoundException(BUDGET_NOT_FOUND);
  }

  /** UMA query de gasto, sempre com os filtros congelados em D-06. */
  private async spendingByCategory(
    tx: Tx,
    userId: string,
    start: string,
    end: string,
  ): Promise<Map<string, number>> {
    const rows = await tx
      .select({ categoryId: transactions.categoryId, amountCents: transactions.amountCents })
      .from(transactions)
      .where(
        and(
          eq(transactions.userId, userId),
          eq(transactions.type, 'expense'),
          eq(transactions.isTransfer, false),
          isNotNull(transactions.categoryId),
          gte(transactions.date, start),
          lt(transactions.date, end),
        ),
      );
    const totals = new Map<string, number>();
    for (const row of rows) {
      if (!Number.isSafeInteger(row.amountCents) || row.amountCents < 0) {
        throw new Error('budgets: valor de gasto fora da faixa inteira segura');
      }
      if (!row.categoryId) continue;
      const total = (totals.get(row.categoryId) ?? 0) + row.amountCents;
      if (!Number.isSafeInteger(total)) {
        throw new Error('budgets: total de gasto fora da faixa inteira segura');
      }
      totals.set(row.categoryId, total);
    }
    return totals;
  }
}
