import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { sql, type SQL } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { z } from 'zod';
import { ofxImportRow, type OfxImportReport, type OfxImportRequest } from '@shared/v1';
import {
  lockAccountsForBalance,
  recalcAccountBalances,
  utcToday,
  type Tx,
} from '../transactions/transactions.service';

const UUID = z.uuid();

/** Limites congelados G1 (brain fase-3) e lote do legado (`ofx-import.service.ts:8`). */
export const OFX_MAX_BYTES = 2 * 1024 * 1024;
export const OFX_MAX_LINES = 5000;
export const OFX_IMPORT_CHUNK_SIZE = 500;
export const OFX_ACCOUNT_NOT_FOUND = 'account-not-found';
export const OFX_CATEGORY_NOT_FOUND = 'category-not-found';
export const OFX_IMPORT_LIMIT = 'import-limit-exceeded';
const OFX_OWNER_NOT_FOUND = 'transaction-not-found';
const MAX_CAUSE_DEPTH = 16;

type ValidRow = z.infer<typeof ofxImportRow>;

/**
 * COR-03: `23505` é SQLSTATE (PostgreSQL Appendix A, consultado 2026-12-05),
 * não texto. Drizzle encapsula o erro do driver em `cause`, por isso a checagem
 * é recursiva, com limite de profundidade e proteção contra ciclo. O helper de
 * conflito de escrita existente cobre só `40P01`/`40001` e NÃO é usado aqui.
 */
export function isUniqueViolation(
  error: unknown,
  depth = 0,
  seen = new WeakSet<object>(),
): boolean {
  if (depth > MAX_CAUSE_DEPTH || error === null || typeof error !== 'object') return false;
  if (seen.has(error)) return false;
  seen.add(error);
  if ((error as { code?: unknown }).code === '23505') return true;
  const cause = (error as { cause?: unknown }).cause;
  return cause !== undefined && isUniqueViolation(cause, depth + 1, seen);
}

export function chunkOf<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

/** G1 também na borda: nenhuma chamada direta contorna o decode do cliente. */
export function assertImportLimit(body: unknown): void {
  const rows = (body as { rows?: unknown } | null | undefined)?.rows;
  const count = Array.isArray(rows) ? rows.length : 0;
  const bytes = Buffer.byteLength(JSON.stringify(body ?? null), 'utf8');
  if (count > OFX_MAX_LINES || bytes > OFX_MAX_BYTES) {
    throw new BadRequestException(`rows: ${OFX_IMPORT_LIMIT}`);
  }
}

/**
 * Borda `ofx` (ADR-001): dono exclusivamente de `Principal.sub` (via
 * `AuthGuard`), validado como UUID antes de qualquer query; `app.cliente_sub`
 * definido por transação e `user_id` filtrado explicitamente em toda leitura.
 * Nenhuma identidade, tenant ou flag de persistência vem do payload.
 */
@Injectable()
export class OfxService {
  constructor(
    @InjectDrizzle('CLIENTE_DB')
    private readonly db: NodePgDatabase,
  ) {}

  async importRows(
    ownerSub: string,
    body: OfxImportRequest,
    asOf: string = utcToday(),
  ): Promise<OfxImportReport> {
    const userId = this.owner(ownerSub);
    assertImportLimit(body);

    const report: OfxImportReport = {
      inserted: 0,
      duplicates: 0,
      failed: 0,
      aborted: 0,
      errors: [],
    };

    // Posse de conta/categoria e hashes já gravados ANTES de qualquer escrita.
    const existing = await this.db.transaction(async (tx) => {
      await this.setOwner(tx, userId);
      await this.assertAccount(tx, userId, body.accountId);
      await this.assertCategories(tx, userId, body.rows);
      return this.existingHashes(tx, userId, body.accountId, body.rows);
    });

    const payload: ValidRow[] = [];
    for (const row of body.rows) {
      const parsed = ofxImportRow.safeParse(row);
      if (!parsed.success) {
        report.failed += 1;
        continue;
      }
      if (existing.has(parsed.data.dedup_hash)) {
        report.duplicates += 1;
        continue;
      }
      payload.push(parsed.data);
    }

    const chunks = chunkOf(payload, OFX_IMPORT_CHUNK_SIZE);
    for (let index = 0; index < chunks.length; index += 1) {
      const chunk = chunks[index];
      if (chunk.length === 0) continue;
      try {
        await this.db.transaction(async (tx) => {
          await this.setOwner(tx, userId);
          await this.insertRows(tx, userId, body.accountId, chunk);
        });
        report.inserted += chunk.length;
      } catch (error) {
        if (isUniqueViolation(error)) {
          // Corrida ou hash repetido no chunk: autoridade é o UNIQUE do banco.
          for (const row of chunk) {
            try {
              await this.db.transaction(async (tx) => {
                await this.setOwner(tx, userId);
                await this.insertRows(tx, userId, body.accountId, [row]);
              });
              report.inserted += 1;
            } catch (rowError) {
              if (isUniqueViolation(rowError)) {
                report.duplicates += 1;
              } else {
                report.failed += 1;
                report.errors.push('row-insert');
              }
            }
          }
          continue;
        }
        // Erro real: payload do chunk perdido e seguintes nem tentados (D-02).
        report.failed += chunk.length;
        report.aborted += chunks
          .slice(index + 1)
          .reduce((total, next) => total + next.length, 0);
        report.errors.push(`chunk-${index + 1}`);
        break;
      }
    }

    // RF-06: UMA chamada à fórmula única, somente se algo foi gravado.
    if (report.inserted > 0) {
      await this.db.transaction(async (tx) => {
        await this.setOwner(tx, userId);
        const initial = await lockAccountsForBalance(tx, userId, [body.accountId]);
        await recalcAccountBalances(tx, userId, [body.accountId], asOf, initial);
      });
    }

    return report;
  }

  private owner(ownerSub: string): string {
    const parsed = UUID.safeParse(ownerSub);
    if (!parsed.success) throw new NotFoundException(OFX_OWNER_NOT_FOUND);
    return parsed.data;
  }

  private async setOwner(tx: Tx, userId: string): Promise<void> {
    await tx.execute(sql`SELECT set_config('app.cliente_sub', ${userId}, true)`);
  }

  private async assertAccount(tx: Tx, userId: string, accountId: string): Promise<void> {
    const rows = await tx.execute(sql`
      SELECT id FROM cliente.accounts
       WHERE user_id = ${userId}::uuid AND id = ${accountId}::uuid
       LIMIT 1`);
    if (rows.rows.length === 0) throw new NotFoundException(OFX_ACCOUNT_NOT_FOUND);
  }

  private async assertCategories(
    tx: Tx,
    userId: string,
    rows: readonly { category_id?: unknown }[],
  ): Promise<void> {
    const ids = [
      ...new Set(
        rows
          .map((row) => row.category_id)
          .filter((id): id is string => typeof id === 'string' && UUID.safeParse(id).success),
      ),
    ];
    if (ids.length === 0) return;
    const found = await tx.execute(sql`
      SELECT id FROM cliente.categories
       WHERE user_id = ${userId}::uuid
         AND id IN (${sql.join(
           ids.map((id) => sql`${id}::uuid`),
           sql`, `,
         )})`);
    if (found.rows.length !== ids.length) throw new NotFoundException(OFX_CATEGORY_NOT_FOUND);
  }

  private async existingHashes(
    tx: Tx,
    userId: string,
    accountId: string,
    rows: readonly { dedup_hash?: unknown }[],
  ): Promise<Set<string>> {
    const hashes = [
      ...new Set(
        rows
          .map((row) => row.dedup_hash)
          .filter((hash): hash is string => typeof hash === 'string' && hash !== ''),
      ),
    ];
    const found = new Set<string>();
    for (const batch of chunkOf(hashes, OFX_IMPORT_CHUNK_SIZE)) {
      const result = await tx.execute(sql`
        SELECT dedup_hash::text AS dedup_hash
          FROM cliente.transactions
         WHERE user_id = ${userId}::uuid
           AND account_id = ${accountId}::uuid
           AND dedup_hash IN (${sql.join(
             batch.map((hash) => sql`${hash}`),
             sql`, `,
           )})`);
      for (const row of result.rows as Array<{ dedup_hash?: string | null }>) {
        if (row.dedup_hash) found.add(row.dedup_hash);
      }
    }
    return found;
  }

  private values(userId: string, accountId: string, row: ValidRow): SQL {
    return sql`(
      ${userId}::uuid, ${accountId}::uuid, ${row.category_id ?? null}::uuid,
      ${row.amount_cents}::bigint, ${row.type}, ${row.description}, ${row.date}::date,
      false, true, NULL::uuid, NULL::uuid, ${row.fitid ?? null}, ${row.dedup_hash}
    )`;
  }

  private async insertRows(
    tx: Tx,
    userId: string,
    accountId: string,
    rows: readonly ValidRow[],
  ): Promise<void> {
    if (rows.length === 0) return;
    await tx.execute(sql`
      INSERT INTO cliente.transactions
        (user_id, account_id, category_id, amount_cents, type, description, date,
         is_transfer, reconciled, installment_plan_id, invoice_id, fitid, dedup_hash)
      VALUES ${sql.join(
        rows.map((row) => this.values(userId, accountId, row)),
        sql`, `,
      )}`);
  }
}
