import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, desc, eq, gte, ilike, inArray, lte, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { transactionWriteConflictEnvelope } from '@shared/v1';
import type {
  CreateTransactionRequest,
  ListTransactionsQuery,
  SetTransactionReconciledRequest,
  TransactionItem,
  TransactionStatus,
  TransactionType,
  TransactionUsageEnvelope,
  TransferRequest,
  UpdateTransactionRequest,
} from '@shared/v1';
import { accounts } from '../accounts/accounts.schema';
import { categories } from '../categories/categories.schema';
import { transactions } from './transactions.schema';

const UUID = z.uuid();

/** Rótulo fixo de falha — sem id, sem PII, sem eco (padrão categories). */
export const TRANSACTION_NOT_FOUND = 'transaction-not-found';
/** Rótulos fixos de vínculo (RF-09); nunca 403 (revelaria existência). */
export const ACCOUNT_NOT_FOUND = 'account-not-found';
export const CATEGORY_NOT_FOUND = 'category-not-found';

/** `40P01` deadlock / `40001` serialização ⇒ 409 sem retry (ADR-001 §5). */
const WRITE_CONFLICT_CODES = new Set(['40P01', '40001']);

export type Tx = Parameters<Parameters<NodePgDatabase['transaction']>[0]>[0];

interface TransactionRowShape {
  id: string;
  accountId: string;
  categoryId: string | null;
  installmentPlanId: string | null;
  invoiceId: string | null;
  installmentNumber: number | null;
  amountCents: number;
  type: string;
  description: string;
  date: string;
  isTransfer: boolean;
  reconciled: boolean;
}

const ROW_COLUMNS = {
  id: transactions.id,
  accountId: transactions.accountId,
  categoryId: transactions.categoryId,
  installmentPlanId: transactions.installmentPlanId,
  invoiceId: transactions.invoiceId,
  installmentNumber: transactions.installmentNumber,
  amountCents: transactions.amountCents,
  type: transactions.type,
  description: transactions.description,
  date: transactions.date,
  isTransfer: transactions.isTransfer,
  reconciled: transactions.reconciled,
} as const;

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
    invoiceId: row.invoiceId,
    installmentNumber: row.installmentNumber,
    amountCents: row.amountCents,
    type: asTransactionType(row.type),
    description: row.description,
    date: row.date,
    isTransfer: row.isTransfer,
    reconciled: row.reconciled,
    status: deriveTransactionStatus(row.reconciled, row.date, today),
  };
}

/** `SUM(bigint)` volta como `numeric`/string; fora de 2^53 falha alto. */
function toSafeInteger(value: string | number | null): number {
  const parsed = typeof value === 'number' ? value : Number(value ?? 0);
  if (!Number.isSafeInteger(parsed)) {
    throw new Error('transactions: saldo fora da faixa inteira segura');
  }
  return parsed;
}

function isWriteConflict(error: unknown): boolean {
  // Drizzle embrulha o erro do driver em `DrizzleQueryError.cause`.
  const direct = (error as { code?: string } | undefined)?.code;
  const cause = (error as { cause?: { code?: string } } | undefined)?.cause?.code;
  const code = direct ?? cause;
  return code !== undefined && WRITE_CONFLICT_CODES.has(code);
}

function conflict(error: 'account-negative-balance' | 'transaction-conflict'): ConflictException {
  return new ConflictException(transactionWriteConflictEnvelope.parse({ version: 'v1', error }));
}

/** Lock determinístico das contas em `id ASC`, com o saldo-base do recalc. */
export async function lockAccountsForBalance(
  tx: Tx,
  userId: string,
  accountIds: readonly string[],
): Promise<Map<string, number>> {
  const ids = [...new Set(accountIds)].sort();
  if (ids.length === 0) throw new NotFoundException(ACCOUNT_NOT_FOUND);
  const rows = await tx
    .select({ id: accounts.id, initialBalanceCents: accounts.initialBalanceCents })
    .from(accounts)
    .where(and(eq(accounts.userId, userId), inArray(accounts.id, ids)))
    .orderBy(asc(accounts.id))
    .for('update');
  if (rows.length !== ids.length) throw new NotFoundException(ACCOUNT_NOT_FOUND);
  return new Map(rows.map((row) => [row.id, row.initialBalanceCents]));
}

/**
 * ÚNICA fórmula de `current_balance_cents`: `initial + Σ deltas`, em UMA query.
 * Compras no cartão (não-transfer com `invoice_id`) não debitam caixa;
 * quitação (`is_transfer` com `invoice_id`) debita UMA vez; transferência pura
 * é neutra. Qualquer módulo que altere saldo chama aqui, dentro da transação.
 */
export async function recalcAccountBalances(
  tx: Tx,
  userId: string,
  accountIds: readonly string[],
  asOf: string,
  initial: ReadonlyMap<string, number>,
): Promise<void> {
  const ids = [...new Set(accountIds)].sort();
  const rows = await tx
    .select({
      accountId: transactions.accountId,
      delta: sql<string>`COALESCE(SUM(CASE
        WHEN ${transactions.isTransfer} AND ${transactions.invoiceId} IS NOT NULL
          THEN -${transactions.amountCents}
        WHEN ${transactions.isTransfer} THEN 0
        WHEN ${transactions.invoiceId} IS NOT NULL THEN 0
        WHEN ${transactions.type} = 'income' THEN ${transactions.amountCents}
        ELSE -${transactions.amountCents}
      END), 0)::bigint`,
    })
    .from(transactions)
    .where(
      and(
        eq(transactions.userId, userId),
        lte(transactions.date, asOf),
        inArray(transactions.accountId, ids),
      ),
    )
    .groupBy(transactions.accountId);

  const deltas = new Map<string, number>();
  for (const row of rows) deltas.set(row.accountId, toSafeInteger(row.delta));

  for (const id of ids) {
    const balance = (initial.get(id) ?? 0) + (deltas.get(id) ?? 0);
    if (balance < 0) throw conflict('account-negative-balance');
    await tx
      .update(accounts)
      .set({ currentBalanceCents: balance })
      .where(and(eq(accounts.id, id), eq(accounts.userId, userId)));
  }
}

/**
 * Borda `transactions` (ADR-001 §3/§5). Toda operação:
 * - deriva o dono EXCLUSIVAMENTE de `Principal.sub` (UUID; não-UUID ⇒ 404 fixo);
 * - abre UMA transação e define `app.cliente_sub` nela (C2, sem `SET ROLE`);
 * - filtra explicitamente `user_id = <dono>` em toda query (defesa em
 *   profundidade; RLS não é a única barreira).
 * Escrita: lock da linha da transação (quando existe) → contas `ORDER BY id`
 * → posse da categoria → escrita → recalc agregado → saldo, no mesmo commit.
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
        .select(ROW_COLUMNS)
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

  /** RF-01 — create atômico: dono do token, conta/categoria do dono, saldo no commit. */
  async create(
    ownerSub: string,
    input: CreateTransactionRequest,
    asOf: string = utcToday(),
  ): Promise<TransactionItem> {
    return this.write(ownerSub, async (tx, userId) => {
      const initial = await this.lockAccounts(tx, userId, [input.accountId]);
      if (input.categoryId) await this.assertCategory(tx, userId, input.categoryId);

      const inserted = await tx
        .insert(transactions)
        .values({
          userId,
          accountId: input.accountId,
          categoryId: input.categoryId ?? null,
          installmentPlanId: null,
          amountCents: input.amountCents,
          type: input.type,
          description: input.description ?? '',
          date: input.date,
          isTransfer: false,
          reconciled: false,
        })
        .returning(ROW_COLUMNS);

      const row = inserted[0] as TransactionRowShape;
      await this.recalcBalances(tx, userId, [input.accountId], asOf, initial);
      return toItem(row, asOf);
    });
  }

  /**
   * Transferência conta→conta (ADR-001 transferência §5): UMA transação com
   * `set_config` → lock das 2 contas `ORDER BY id` → insert único de 2 linhas
   * (`is_transfer=false`, `reconciled=true`, mesmo `split_group_id` do
   * servidor) → recalc agregado das 2 contas. Suficiência é checada APÓS o
   * insert e SOB lock (projetado < 0 ⇒ 409 + rollback total). Sem retry;
   * `40P01`/`40001` ⇒ 409 via `write()`.
   */
  async transfer(
    ownerSub: string,
    input: TransferRequest,
    asOf: string = utcToday(),
  ): Promise<{ outId: string; inId: string; splitGroupId: string }> {
    // Dono da transferência resolve para `account-not-found` (sem eco) quando
    // o `sub` não é UUID — antes de qualquer query (SPEC §5.4 / ADR §6).
    if (!UUID.safeParse(ownerSub).success) throw new NotFoundException(ACCOUNT_NOT_FOUND);
    return this.write(ownerSub, async (tx, userId) => {
      if (input.sourceAccountId === input.targetAccountId) {
        throw new BadRequestException('targetAccountId: transfer-same-account');
      }
      if (input.date > asOf) {
        throw new BadRequestException('date: transfer-future-date não é aceita');
      }
      const initial = await this.lockAccounts(tx, userId, [
        input.sourceAccountId,
        input.targetAccountId,
      ]);
      const splitGroupId = randomUUID();
      const description = input.description ?? '';

      const inserted = await tx
        .insert(transactions)
        .values([
          {
            userId,
            accountId: input.sourceAccountId,
            categoryId: null,
            installmentPlanId: null,
            amountCents: input.amountCents,
            type: 'expense',
            description,
            date: input.date,
            isTransfer: false,
            reconciled: true,
            splitGroupId,
          },
          {
            userId,
            accountId: input.targetAccountId,
            categoryId: null,
            installmentPlanId: null,
            amountCents: input.amountCents,
            type: 'income',
            description,
            date: input.date,
            isTransfer: false,
            reconciled: true,
            splitGroupId,
          },
        ])
        .returning({ id: transactions.id, accountId: transactions.accountId });

      if (inserted.length !== 2) {
        throw new Error('transfer: insert único deveria devolver 2 linhas');
      }
      await this.recalcBalances(
        tx,
        userId,
        [input.sourceAccountId, input.targetAccountId],
        asOf,
        initial,
      );

      const outId = inserted.find((row) => row.accountId === input.sourceAccountId)?.id;
      const inId = inserted.find((row) => row.accountId === input.targetAccountId)?.id;
      if (!outId || !inId) {
        throw new Error('transfer: linhas retornadas sem o par origem/destino');
      }
      return { outId, inId, splitGroupId };
    });
  }

  /** RF-02 — patch parcial; muda de conta ⇒ recalcula a união ordenada por id. */
  async update(
    ownerSub: string,
    transactionId: string,
    patch: UpdateTransactionRequest,
    asOf: string = utcToday(),
  ): Promise<TransactionItem> {
    return this.write(ownerSub, async (tx, userId) => {
      const id = this.requireUuid(transactionId);
      const current = await this.lockTransaction(tx, userId, id);
      const accountIds =
        patch.accountId === undefined
          ? [current.accountId]
          : [current.accountId, patch.accountId];
      const initial = await this.lockAccounts(tx, userId, accountIds);
      if (patch.categoryId != null) await this.assertCategory(tx, userId, patch.categoryId);

      const values: {
        accountId?: string;
        categoryId?: string | null;
        amountCents?: number;
        type?: TransactionType;
        description?: string;
        date?: string;
      } = {};
      if (patch.accountId !== undefined) values.accountId = patch.accountId;
      if (patch.categoryId !== undefined) values.categoryId = patch.categoryId ?? null;
      if (patch.amountCents !== undefined) values.amountCents = patch.amountCents;
      if (patch.type !== undefined) values.type = patch.type;
      if (patch.description !== undefined) values.description = patch.description;
      if (patch.date !== undefined) values.date = patch.date;

      const updated = await tx
        .update(transactions)
        .set(values)
        .where(and(eq(transactions.id, id), eq(transactions.userId, userId)))
        .returning(ROW_COLUMNS);
      if (updated.length === 0) throw new NotFoundException(TRANSACTION_NOT_FOUND);

      await this.recalcBalances(tx, userId, accountIds, asOf, initial);
      return toItem(updated[0] as TransactionRowShape, asOf);
    });
  }

  /**
   * RF-03 — delete do dono; ausente/estrangeira ⇒ 404, nunca sucesso silencioso.
   * Resíduo declarado (sem FK em `account_id`): se a conta já não existir, o
   * lock da conta falha com 404 `account-not-found` ANTES do `DELETE` e a linha
   * permanece — não há remoção silenciosa. Limpar órfãos é fatia própria.
   */
  async remove(
    ownerSub: string,
    transactionId: string,
    asOf: string = utcToday(),
  ): Promise<void> {
    await this.write(ownerSub, async (tx, userId) => {
      const id = this.requireUuid(transactionId);
      const current = await this.lockTransaction(tx, userId, id);
      const initial = await this.lockAccounts(tx, userId, [current.accountId]);

      const removed = await tx
        .delete(transactions)
        .where(and(eq(transactions.id, id), eq(transactions.userId, userId)))
        .returning({ id: transactions.id });
      if (removed.length === 0) throw new NotFoundException(TRANSACTION_NOT_FOUND);

      await this.recalcBalances(tx, userId, [current.accountId], asOf, initial);
    });
  }

  /** RF-04 — caminho único do flag; recalc só quando o lançamento afeta saldo. */
  async setReconciled(
    ownerSub: string,
    transactionId: string,
    input: SetTransactionReconciledRequest,
    asOf: string = utcToday(),
  ): Promise<TransactionItem> {
    return this.write(ownerSub, async (tx, userId) => {
      const id = this.requireUuid(transactionId);
      const current = await this.lockTransaction(tx, userId, id);
      const affectsBalance = current.date <= asOf && current.amountCents > 0;
      const initial = affectsBalance
        ? await this.lockAccounts(tx, userId, [current.accountId])
        : new Map<string, number>();

      const updated = await tx
        .update(transactions)
        .set({ reconciled: input.reconciled })
        .where(and(eq(transactions.id, id), eq(transactions.userId, userId)))
        .returning(ROW_COLUMNS);
      if (updated.length === 0) throw new NotFoundException(TRANSACTION_NOT_FOUND);

      if (affectsBalance) {
        await this.recalcBalances(tx, userId, [current.accountId], asOf, initial);
      }
      return toItem(updated[0] as TransactionRowShape, asOf);
    });
  }

  private async write<T>(
    ownerSub: string,
    work: (tx: Tx, userId: string) => Promise<T>,
  ): Promise<T> {
    const userId = this.owner(ownerSub);
    try {
      return await this.db.transaction(async (tx) => {
        await this.setOwner(tx, userId);
        return work(tx, userId);
      });
    } catch (error) {
      // Sem retry: deadlock/serialização vira 409 tipado, nunca 500 com detalhe.
      if (isWriteConflict(error)) throw conflict('transaction-conflict');
      throw error;
    }
  }

  /** Lock determinístico das contas em `id ASC`; contagem ≠ ids ⇒ 404. */
  private async lockAccounts(
    tx: Tx,
    userId: string,
    accountIds: readonly string[],
  ): Promise<Map<string, number>> {
    return lockAccountsForBalance(tx, userId, accountIds);
  }

  /** Lock da linha da transação: serializa update/delete/`reconciled` do mesmo id. */
  private async lockTransaction(
    tx: Tx,
    userId: string,
    id: string,
  ): Promise<TransactionRowShape> {
    const rows = await tx
      .select(ROW_COLUMNS)
      .from(transactions)
      .where(and(eq(transactions.id, id), eq(transactions.userId, userId)))
      .limit(1)
      .for('update');
    if (rows.length === 0) throw new NotFoundException(TRANSACTION_NOT_FOUND);
    return rows[0] as TransactionRowShape;
  }

  private async assertCategory(tx: Tx, userId: string, categoryId: string): Promise<void> {
    const rows = await tx
      .select({ id: categories.id })
      .from(categories)
      .where(and(eq(categories.id, categoryId), eq(categories.userId, userId)))
      .limit(1);
    if (rows.length === 0) throw new NotFoundException(CATEGORY_NOT_FOUND);
  }

  /** Fórmula única exportada: usada também pelo módulo `cards`. */
  private async recalcBalances(
    tx: Tx,
    userId: string,
    accountIds: readonly string[],
    asOf: string,
    initial: ReadonlyMap<string, number>,
  ): Promise<void> {
    await recalcAccountBalances(tx, userId, accountIds, asOf, initial);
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

  /** `:id` não-UUID é recurso inexistente ⇒ 404 fixo, nunca 400/eco. */
  private requireUuid(value: string): string {
    const parsed = UUID.safeParse(value);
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
