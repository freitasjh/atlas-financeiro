import {
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { z } from 'zod';
import { categoryInUseEnvelope } from '@shared/v1';
import type {
  CategoryResponse,
  CategoryType,
  CreateCategoryRequest,
  UpdateCategoryRequest,
} from '@shared/v1';
import { categories } from './categories.schema';
import { transactions } from '../transactions/transactions.schema';

const UUID = z.uuid();

/** Rótulo fixo de falha (accounts.service.ts:11) — sem id, sem PII, sem eco. */
export const CATEGORY_NOT_FOUND = 'category-not-found';

/**
 * RF-05 — a fonte lógica de uso (`cliente.transactions`, agora criada pela
 * migration `004`). Se ela faltar (banco não migrado), TODA rota que lê uso
 * falha explícito com 503; NUNCA devolve 0 (0 liberaria o DELETE de uma
 * categoria ainda em uso).
 */
export const USAGE_SOURCE_MISSING = 'usage-source-missing';

type Tx = Parameters<Parameters<NodePgDatabase['transaction']>[0]>[0];

interface CategoryRowShape {
  id: string;
  name: string;
  type: string;
  colorHex: string | null;
}

function asCategoryType(value: string): CategoryType {
  return value === 'income' ? 'income' : 'expense';
}

function toResponse(row: CategoryRowShape, usageCount: number): CategoryResponse {
  return {
    id: row.id,
    name: row.name,
    type: asCategoryType(row.type),
    color: row.colorHex ?? null,
    usageCount,
  };
}

/**
 * Borda `categories` (ADR-001 RF-01/02/04/05). Toda operação:
 * - deriva o dono EXCLUSIVAMENTE de `Principal.sub` (UUID; não-UUID ⇒ 404 fixo);
 * - abre uma transação e define `app.cliente_sub` nela (C2, sem `SET ROLE`);
 * - filtra explicitamente `user_id = <dono>` em toda leitura/escrita.
 * `accounts`/`categories` vivem no mesmo `CLIENTE_DB` nomeado; sem cliente
 * remoto e sem tipos de banco público; escopo por `user_id` apenas.
 */
@Injectable()
export class CategoriesService {
  constructor(
    @InjectDrizzle('CLIENTE_DB')
    private readonly db: NodePgDatabase,
  ) {}

  async list(ownerSub: string): Promise<CategoryResponse[]> {
    const userId = this.owner(ownerSub);
    return this.db.transaction(async (tx) => {
      await this.setOwner(tx, userId);
      await this.assertUsageSource(tx);
      const rows = await tx
        .select({
          id: categories.id,
          name: categories.name,
          type: categories.type,
          colorHex: categories.colorHex,
        })
        .from(categories)
        .where(eq(categories.userId, userId))
        .orderBy(asc(categories.name));
      const counts = await this.usageCounts(tx, userId, rows.map((row) => row.id));
      return rows.map((row) => toResponse(row, counts.get(row.id) ?? 0));
    });
  }

  async usage(ownerSub: string, categoryId: string): Promise<number> {
    const userId = this.owner(ownerSub);
    const id = this.categoryId(categoryId);
    return this.db.transaction(async (tx) => {
      await this.setOwner(tx, userId);
      await this.assertUsageSource(tx);
      await this.assertOwned(tx, userId, id);
      return this.countUsage(tx, userId, id);
    });
  }

  async create(ownerSub: string, input: CreateCategoryRequest): Promise<CategoryResponse> {
    const userId = this.owner(ownerSub);
    return this.db.transaction(async (tx) => {
      await this.setOwner(tx, userId);
      // Colunas permitidas: name/type/color_hex. parent_id/is_system nunca.
      const inserted = await tx
        .insert(categories)
        .values({
          userId,
          name: input.name,
          type: input.type,
          colorHex: input.color ?? null,
        })
        .returning({
          id: categories.id,
          name: categories.name,
          type: categories.type,
          colorHex: categories.colorHex,
        });
      return toResponse(inserted[0] as CategoryRowShape, 0);
    });
  }

  async update(
    ownerSub: string,
    categoryId: string,
    patch: UpdateCategoryRequest,
  ): Promise<CategoryResponse> {
    const userId = this.owner(ownerSub);
    const id = this.categoryId(categoryId);
    return this.db.transaction(async (tx) => {
      await this.setOwner(tx, userId);
      await this.assertUsageSource(tx);
      const current = await this.assertOwned(tx, userId, id);

      const values: { name?: string; type?: string; colorHex?: string | null } = {};
      if (patch.name !== undefined) values.name = patch.name;
      if (patch.type !== undefined) values.type = patch.type;
      if (patch.color !== undefined) values.colorHex = patch.color ?? null;

      let row: CategoryRowShape = current;
      if (Object.keys(values).length > 0) {
        const updated = await tx
          .update(categories)
          .set(values)
          .where(and(eq(categories.id, id), eq(categories.userId, userId)))
          .returning({
            id: categories.id,
            name: categories.name,
            type: categories.type,
            colorHex: categories.colorHex,
          });
        if (updated.length === 0) throw new NotFoundException(CATEGORY_NOT_FOUND);
        row = updated[0] as CategoryRowShape;
      }

      const usageCount = await this.countUsage(tx, userId, id);
      return toResponse(row, usageCount);
    });
  }

  /**
   * RF-05 — guard → contagem → DELETE na MESMA transação. Uso > 0 recusa com
   * 409 + contagem e não remove nada; `DELETE` de 0 linhas (corrida) ⇒ 404,
   * nunca sucesso silencioso. Delete em sombra: o frontend não fia.
   */
  async delete(ownerSub: string, categoryId: string): Promise<void> {
    const userId = this.owner(ownerSub);
    const id = this.categoryId(categoryId);
    await this.db.transaction(async (tx) => {
      await this.setOwner(tx, userId);
      await this.assertUsageSource(tx);
      await this.assertOwned(tx, userId, id);

      const usageCount = await this.countUsage(tx, userId, id);
      if (usageCount > 0) {
        // Corpo tipado pelo contrato v1 (não um literal solto): divergência
        // entre serviço e `categoryInUseEnvelope` falha aqui, não no cliente.
        throw new ConflictException(
          categoryInUseEnvelope.parse({
            version: 'v1',
            error: 'category-in-use',
            usageCount,
          }),
        );
      }

      const removed = await tx
        .delete(categories)
        .where(and(eq(categories.id, id), eq(categories.userId, userId)))
        .returning({ id: categories.id });
      if (removed.length === 0) throw new NotFoundException(CATEGORY_NOT_FOUND);
    });
  }

  /** `Principal.sub` é string; `user_id` é uuid. Não-UUID falha fechado em 404. */
  private owner(ownerSub: string): string {
    const parsed = UUID.safeParse(ownerSub);
    if (!parsed.success) throw new NotFoundException(CATEGORY_NOT_FOUND);
    return parsed.data;
  }

  private categoryId(value: string): string {
    const parsed = UUID.safeParse(value);
    if (!parsed.success) throw new NotFoundException(CATEGORY_NOT_FOUND);
    return parsed.data;
  }

  private async setOwner(tx: Tx, userId: string): Promise<void> {
    await tx.execute(sql`SELECT set_config('app.cliente_sub', ${userId}, true)`);
  }

  /**
   * Guard de dependência (RF-05): `cliente.transactions` vem da migration `004`
   * e pode não existir em um banco não migrado. Sem ela, qualquer leitura de
   * uso devolve 503 explícito; um 0 silencioso faria o DELETE remover categoria
   * em uso. Roda na mesma transação do caso de uso, então vale para as 4 rotas
   * que leem uso.
   */
  private async assertUsageSource(tx: Tx): Promise<void> {
    const probe = await tx.execute<{ present: boolean }>(
      sql`SELECT to_regclass('cliente.transactions') IS NOT NULL AS present`,
    );
    if (probe.rows[0]?.present !== true) {
      throw new ServiceUnavailableException(USAGE_SOURCE_MISSING);
    }
  }

  private async assertOwned(tx: Tx, userId: string, id: string): Promise<CategoryRowShape> {
    const rows = await tx
      .select({
        id: categories.id,
        name: categories.name,
        type: categories.type,
        colorHex: categories.colorHex,
      })
      .from(categories)
      .where(and(eq(categories.id, id), eq(categories.userId, userId)))
      .limit(1);
    if (rows.length === 0) throw new NotFoundException(CATEGORY_NOT_FOUND);
    return rows[0] as CategoryRowShape;
  }

  /** Uso em UMA query em lote (sem N+1), sempre filtrado pelo dono. */
  private async usageCounts(
    tx: Tx,
    userId: string,
    ids: string[],
  ): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    if (ids.length === 0) return counts;
    const rows = await tx
      .select({ categoryId: transactions.categoryId })
      .from(transactions)
      .where(
        and(
          eq(transactions.userId, userId),
          inArray(transactions.categoryId, ids),
        ),
      );
    for (const row of rows) {
      if (!row.categoryId) continue;
      counts.set(row.categoryId, (counts.get(row.categoryId) ?? 0) + 1);
    }
    return counts;
  }

  private async countUsage(tx: Tx, userId: string, categoryId: string): Promise<number> {
    const rows = await tx
      .select({ value: sql<number>`count(*)::int` })
      .from(transactions)
      .where(
        and(
          eq(transactions.userId, userId),
          eq(transactions.categoryId, categoryId),
        ),
      );
    return rows[0]?.value ?? 0;
  }
}
