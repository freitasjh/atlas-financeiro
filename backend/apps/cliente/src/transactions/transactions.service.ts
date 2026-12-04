import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, desc, eq, gte, ilike, inArray, lte, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { z } from 'zod';
import type {
  ListTransactionsQuery,
  TransactionItem,
  TransactionStatus,
  TransactionUsageEnvelope,
} from '@shared/v1';
import { transactions } from './transactions.schema';

const UUID = z.uuid();

/** Rótulo fixo de falha — sem id, sem PII, sem eco (padrão categories). */
export const TRANSACTION_NOT_FOUND = 'transaction-not-found';

type Tx = Parameters<Parameters<NodePgDatabase['transaction']>[0]>[0];

interface TransactionRowShape {
  id: string;
  accountId: string;
  categoryId: string | null;
  installmentPlanId: string | null;
  amountCents: number;
  type: string;
  description: string;
  date: string;
  isTransfer: boolean;
  reconciled: boolean;
}

export function utcToday(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Tipo persistido fora do CHECK do banco é corrupção: falha alto, não adivinha. */
export function asTransactionType(value: string): TransactionItem['type'] {
  if (value === 'income' || value === 'expense') return value;
  throw new Error(`transactions: tipo inválido no banco (${value})`);
}

/** Derivação congelada (ADR-001 §3): reconciled > futuro > posted. */
export function deriveTransactionStatus(
  reconciled: boolean,
  date: string,
  today: string = utcToday(),
): TransactionStatus {
  if (reconciled) return 'reconciled';
  if (date > today) return 'pending';
  return 'posted';
}

function toItem(row: TransactionRowShape, today: string): TransactionItem {
  return {
    id: row.id,
    accountId: row.accountId,
    categoryId: row.categoryId,
    installmentPlanId: row.installmentPlanId,
    amountCents: row.amountCents,
    type: asTransactionType(row.type),
    description: row.description,
    date: row.date,
    isTransfer: row.isTransfer,
    reconciled: row.reconciled,
    status: deriveTransactionStatus(row.reconciled, row.date, today),
  };
}

/**
 * Borda `transactions` SOMENTE LEITURA (ADR-001 §3/§5). Toda operação:
 * - deriva o dono EXCLUSIVAMENTE de `Principal.sub` (UUID; não-UUID ⇒ 404 fixo);
 * - abre transação e define `app.cliente_sub` nela (C2, sem `SET ROLE`);
 * - filtra explicitamente `user_id = <dono>` em toda query (defesa em
 *   profundidade; RLS não é a única barreira).
 * Nenhum INSERT/UPDATE/DELETE existe aqui (RF-05).
 */
@Injectable()
export class TransactionsService {
  constructor(
    @InjectDrizzle('CLIENTE_DB')
    private readonly db: NodePgDatabase,
  ) {}

  async list(ownerSub: string, query: ListTransactionsQuery): Promise<{
    items: TransactionItem[];
    total: number;
    page: number;
    pageSize: number;
  }> {
    const userId = this.owner(ownerSub);
    return this.db.transaction(async (tx) => {
      await this.setOwner(tx, userId);
      const where = this.listWhere(userId, query);

      const counted = await tx
        .select({ value: sql<number>`count(*)::int` })
        .from(transactions)
        .where(where);

      const rows = await tx
        .select({
          id: transactions.id,
          accountId: transactions.accountId,
          categoryId: transactions.categoryId,
          installmentPlanId: transactions.installmentPlanId,
          amountCents: transactions.amountCents,
          type: transactions.type,
          description: transactions.description,
          date: transactions.date,
          isTransfer: transactions.isTransfer,
          reconciled: transactions.reconciled,
        })
        .from(transactions)
        .where(where)
        .orderBy(desc(transactions.date), desc(transactions.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize);

      const today = utcToday();
      const page = rows.map((row) => toItem(row as TransactionRowShape, today));
      // Semântica preservada (R12): status filtra DEPOIS da página e `total`
      // não o considera. Corrigir exige ADR próprio.
      const items = query.status ? page.filter((item) => item.status === query.status) : page;

      return {
        items,
        total: counted[0]?.value ?? 0,
        page: query.page,
        pageSize: query.pageSize,
      };
    });
  }

  async usage(
    ownerSub: string,
    rawCategoryIds: string,
  ): Promise<TransactionUsageEnvelope['data']> {
    const userId = this.owner(ownerSub);
    const ids = this.categoryIds(rawCategoryIds);
    return this.db.transaction(async (tx) => {
      await this.setOwner(tx, userId);
      // UMA query em lote; sem N+1 (ADR-001 §3 item 6).
      const rows = await tx
        .select({
          categoryId: transactions.categoryId,
          usageCount: sql<number>`count(*)::int`,
        })
        .from(transactions)
        .where(and(eq(transactions.userId, userId), inArray(transactions.categoryId, ids)))
        .groupBy(transactions.categoryId);

      const counts = new Map<string, number>();
      for (const row of rows) {
        if (row.categoryId) counts.set(row.categoryId, row.usageCount);
      }
      return {
        usage: ids.map((categoryId) => ({
          categoryId,
          usageCount: counts.get(categoryId) ?? 0,
        })),
      };
    });
  }

  private listWhere(userId: string, query: ListTransactionsQuery) {
    const conditions = [eq(transactions.userId, userId)];
    if (query.type) conditions.push(eq(transactions.type, query.type));
    if (query.from) conditions.push(gte(transactions.date, query.from));
    if (query.to) conditions.push(lte(transactions.date, query.to));
    // `%`/`_` do usuário permanecem curingas de ILIKE, igual ao legado
    // (`transactions.service.ts:202-210`); mudar a semântica exigiria ADR.
    if (query.search) conditions.push(ilike(transactions.description, `%${query.search}%`));
    return and(...conditions);
  }

  /** `Principal.sub` é string; `user_id` é uuid. Não-UUID falha fechado em 404. */
  private owner(ownerSub: string): string {
    const parsed = UUID.safeParse(ownerSub);
    if (!parsed.success) throw new NotFoundException(TRANSACTION_NOT_FOUND);
    return parsed.data;
  }

  private async setOwner(tx: Tx, userId: string): Promise<void> {
    await tx.execute(sql`SELECT set_config('app.cliente_sub', ${userId}, true)`);
  }

  /** CSV 1..200 UUIDs únicos; parse/validação antes da query (400 campo nomeado). */
  private categoryIds(raw: string): string[] {
    const parts = raw.split(',').map((part) => part.trim());
    const invalid =
      parts.length < 1 ||
      parts.length > 200 ||
      parts.some((part) => !UUID.safeParse(part).success);
    if (invalid) {
      throw new BadRequestException('categoryIds: deve conter 1 a 200 UUIDs únicos');
    }
    if (new Set(parts).size !== parts.length) {
      throw new BadRequestException('categoryIds: ids duplicados não são aceitos');
    }
    return parts;
  }
}
