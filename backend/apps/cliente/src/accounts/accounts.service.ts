import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, eq, ne, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { z } from 'zod';
import {
  accountConnectionStatusSchema,
  accountTypeSchema,
  accountWriteConflictEnvelope,
} from '@shared/v1';
import type {
  AccountItem,
  CreateAccountRequest,
  UpdateAccountRequest,
} from '@shared/v1';
import { transactions } from '../transactions/transactions.schema';
import { accounts } from './accounts.schema';

const UUID = z.uuid();

/** Rótulo fixo de falha (0046:39) — sem id, sem PII, sem detalhe do dono. */
export const ACCOUNT_NOT_FOUND = 'account-not-found';
/** Referência conhecida em `cliente.transactions` do dono. */
export const ACCOUNT_HAS_HISTORY = 'account-has-history';

/** `23505` principal concorrente / `40P01` deadlock / `40001` serialização. */
const WRITE_CONFLICT_CODES = new Set(['23505', '40P01', '40001']);

type Tx = Parameters<Parameters<NodePgDatabase['transaction']>[0]>[0];

interface AccountRowShape {
  id: string;
  name: string;
  type: string;
  initialBalanceCents: number;
  currentBalanceCents: number;
  color: string | null;
  institution: string | null;
  agency: string | null;
  accountNumber: string | null;
  accountDigit: string | null;
  isDefault: boolean;
  connectionStatus: string;
}

const ROW_COLUMNS = {
  id: accounts.id,
  name: accounts.name,
  type: accounts.type,
  initialBalanceCents: accounts.initialBalanceCents,
  currentBalanceCents: accounts.currentBalanceCents,
  color: accounts.color,
  institution: accounts.institution,
  agency: accounts.agency,
  accountNumber: accounts.accountNumber,
  accountDigit: accounts.accountDigit,
  isDefault: accounts.isDefault,
  connectionStatus: accounts.connectionStatus,
} as const;

/** Tipo persistido fora do CHECK do banco é corrupção: falha alto, não adivinha. */
function asAccountType(value: string): AccountItem['type'] {
  const parsed = accountTypeSchema.safeParse(value);
  if (!parsed.success) throw new Error(`accounts: tipo inválido no banco (${value})`);
  return parsed.data;
}

function asConnectionStatus(value: string): AccountItem['connectionStatus'] {
  const parsed = accountConnectionStatusSchema.safeParse(value);
  if (!parsed.success) {
    throw new Error(`accounts: connection_status inválido no banco (${value})`);
  }
  return parsed.data;
}

function toSafeInteger(value: string | number | null): number {
  const parsed = typeof value === 'number' ? value : Number(value ?? 0);
  if (!Number.isSafeInteger(parsed)) {
    throw new Error('accounts: saldo fora da faixa inteira segura');
  }
  return parsed;
}

function toItem(row: AccountRowShape): AccountItem {
  return {
    id: row.id,
    name: row.name,
    type: asAccountType(row.type),
    initialBalanceCents: toSafeInteger(row.initialBalanceCents),
    currentBalanceCents: toSafeInteger(row.currentBalanceCents),
    color: row.color,
    institution: row.institution,
    agency: row.agency,
    accountNumber: row.accountNumber,
    accountDigit: row.accountDigit,
    isDefault: row.isDefault,
    connectionStatus: asConnectionStatus(row.connectionStatus),
  };
}

function isWriteConflict(error: unknown): boolean {
  // Drizzle embrulha o erro do driver em `DrizzleQueryError.cause`.
  const direct = (error as { code?: string } | undefined)?.code;
  const cause = (error as { cause?: { code?: string } } | undefined)?.cause?.code;
  const code = direct ?? cause;
  return code !== undefined && WRITE_CONFLICT_CODES.has(code);
}

function conflict(
  error: 'account-has-history' | 'account-conflict',
): ConflictException {
  return new ConflictException(accountWriteConflictEnvelope.parse({ version: 'v1', error }));
}

/**
 * Borda `accounts` (ADR-001 accounts frontend). Toda operação:
 * - deriva o dono EXCLUSIVAMENTE de `Principal.sub` (UUID; não-UUID ⇒ 404 fixo);
 * - abre UMA transação e define `app.cliente_sub` nela (C2, sem `SET ROLE`);
 * - filtra explicitamente `user_id = <dono>` em toda query.
 * O saldo `current_balance_cents` só é escrito no INSERT do `create` (seed
 * `current = initial`) e pelo recalc de `transactions`; `update` nunca o toca.
 */
@Injectable()
export class AccountsService {
  constructor(
    @InjectDrizzle('CLIENTE_DB')
    private readonly db: NodePgDatabase,
  ) {}

  async list(ownerSub: string): Promise<AccountItem[]> {
    const userId = this.owner(ownerSub);
    return this.db.transaction(async (tx) => {
      await this.setOwner(tx, userId);
      const rows = await tx
        .select(ROW_COLUMNS)
        .from(accounts)
        .where(eq(accounts.userId, userId))
        .orderBy(asc(accounts.name), asc(accounts.id));
      return rows.map((row) => toItem(row as AccountRowShape));
    });
  }

  async create(ownerSub: string, input: CreateAccountRequest): Promise<AccountItem> {
    return this.write(ownerSub, async (tx, userId) => {
      const inserted = await tx
        .insert(accounts)
        .values({
          userId,
          name: input.name,
          type: input.type,
          initialBalanceCents: input.initialBalanceCents,
          // Caso base do saldo (Σ = 0): a única escrita de `current` fora do recalc.
          currentBalanceCents: input.initialBalanceCents,
          color: input.color ?? null,
          institution: input.institution ?? null,
          agency: input.agency ?? null,
          accountNumber: input.accountNumber ?? null,
          accountDigit: input.accountDigit ?? null,
          isDefault: false,
          connectionStatus: input.connectionStatus ?? 'manual',
        })
        .returning(ROW_COLUMNS);
      const row = inserted[0] as AccountRowShape;

      if (input.isDefault === true) {
        await this.promoteDefault(tx, userId, row.id);
        return toItem({ ...row, isDefault: true });
      }
      return toItem(row);
    });
  }

  async update(
    ownerSub: string,
    accountId: string,
    patch: UpdateAccountRequest,
  ): Promise<AccountItem> {
    return this.write(ownerSub, async (tx, userId) => {
      const id = this.requireUuid(accountId);
      await this.lockOwned(tx, userId, id);

      const values: {
        name?: string;
        type?: string;
        color?: string | null;
        institution?: string | null;
        agency?: string | null;
        accountNumber?: string | null;
        accountDigit?: string | null;
      } = {};
      if (patch.name !== undefined) values.name = patch.name;
      if (patch.type !== undefined) values.type = patch.type;
      if (patch.color !== undefined) values.color = patch.color;
      if (patch.institution !== undefined) values.institution = patch.institution;
      if (patch.agency !== undefined) values.agency = patch.agency;
      if (patch.accountNumber !== undefined) values.accountNumber = patch.accountNumber;
      if (patch.accountDigit !== undefined) values.accountDigit = patch.accountDigit;

      // Contrato HTTP já rejeita `{}`; defesa extra contra `.set({})` ⇒ 500.
      if (Object.keys(values).length === 0) {
        const current = await tx
          .select(ROW_COLUMNS)
          .from(accounts)
          .where(and(eq(accounts.id, id), eq(accounts.userId, userId)))
          .limit(1);
        if (current.length === 0) throw new NotFoundException(ACCOUNT_NOT_FOUND);
        return toItem(current[0] as AccountRowShape);
      }

      const updated = await tx
        .update(accounts)
        .set(values)
        .where(and(eq(accounts.id, id), eq(accounts.userId, userId)))
        .returning(ROW_COLUMNS);
      if (updated.length === 0) throw new NotFoundException(ACCOUNT_NOT_FOUND);
      return toItem(updated[0] as AccountRowShape);
    });
  }

  async remove(ownerSub: string, accountId: string): Promise<void> {
    await this.write(ownerSub, async (tx, userId) => {
      const id = this.requireUuid(accountId);
      await this.lockOwned(tx, userId, id);

      const referenced = await tx
        .select({ id: transactions.id })
        .from(transactions)
        .where(and(eq(transactions.userId, userId), eq(transactions.accountId, id)))
        .limit(1);
      if (referenced.length > 0) throw conflict(ACCOUNT_HAS_HISTORY);

      const removed = await tx
        .delete(accounts)
        .where(and(eq(accounts.id, id), eq(accounts.userId, userId)))
        .returning({ id: accounts.id });
      if (removed.length === 0) throw new NotFoundException(ACCOUNT_NOT_FOUND);
    });
  }

  async setDefaultAccount(ownerSub: string, accountId: string): Promise<void> {
    await this.write(ownerSub, async (tx, userId) => {
      const id = this.requireUuid(accountId);
      await this.lockOwned(tx, userId, id);
      await this.promoteDefault(tx, userId, id);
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
      // Sem retry: conflito de principal/serialização vira 409 tipado.
      if (isWriteConflict(error)) throw conflict('account-conflict');
      throw error;
    }
  }

  /** Lock da linha do dono (`FOR UPDATE`); 0 linhas ⇒ 404 fixo, nunca 403. */
  private async lockOwned(tx: Tx, userId: string, id: string): Promise<void> {
    const rows = await tx
      .select({ id: accounts.id })
      .from(accounts)
      .where(and(eq(accounts.id, id), eq(accounts.userId, userId)))
      .limit(1)
      .for('update');
    if (rows.length === 0) throw new NotFoundException(ACCOUNT_NOT_FOUND);
  }

  /**
   * Regra única de principal: desmarca a anterior e promove a nova, nessa
   * ordem, na MESMA transação (sob `ux_accounts_user_default`, 003:13-14).
   */
  private async promoteDefault(tx: Tx, userId: string, accountId: string): Promise<void> {
    await tx
      .update(accounts)
      .set({ isDefault: false })
      .where(
        and(
          eq(accounts.userId, userId),
          eq(accounts.isDefault, true),
          ne(accounts.id, accountId),
        ),
      );

    await tx
      .update(accounts)
      .set({ isDefault: true })
      .where(and(eq(accounts.id, accountId), eq(accounts.userId, userId)));
  }

  private async setOwner(tx: Tx, userId: string): Promise<void> {
    await tx.execute(sql`SELECT set_config('app.cliente_sub', ${userId}, true)`);
  }

  /** `Principal.sub` é string; `user_id` é uuid. Não-UUID falha fechado em 404. */
  private owner(ownerSub: string): string {
    const parsed = UUID.safeParse(ownerSub);
    if (!parsed.success) throw new NotFoundException(ACCOUNT_NOT_FOUND);
    return parsed.data;
  }

  /** `:id` não-UUID é recurso inexistente ⇒ 404 fixo, nunca 400/eco. */
  private requireUuid(value: string): string {
    const parsed = UUID.safeParse(value);
    if (!parsed.success) throw new NotFoundException(ACCOUNT_NOT_FOUND);
    return parsed.data;
  }
}
