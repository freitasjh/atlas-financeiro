import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, ne, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { z } from 'zod';
import { accounts } from './accounts.schema';

const UUID = z.uuid();

/** Rótulo fixo de falha (0046:39) — sem id, sem PII, sem detalhe do dono. */
export const ACCOUNT_NOT_FOUND = 'account-not-found';

/**
 * Reimplementa a semântica de `public.set_default_account` (0046:28-53) em TS:
 * dono vem do token; conta ausente/estrangeira falha ANTES de qualquer escrita;
 * desmarcar e promover ocorrem na MESMA transação, nessa ordem, para não violar
 * `ux_accounts_user_default` (0045:18-20).
 */
@Injectable()
export class AccountsService {
  constructor(
    @InjectDrizzle('CLIENTE_DB')
    private readonly db: NodePgDatabase,
  ) {}

  async setDefaultAccount(ownerSub: string, accountId: string): Promise<void> {
    // Contrato do dono: `Principal.sub` é `string` (token-verifier.ts), mas
    // `cliente.accounts.user_id` é `uuid`. Um token válido com `sub` não-UUID
    // não pode possuir conta alguma, então falha fechado como 404 fixo antes
    // de qualquer escrita — sem 401 (o token é válido) e sem ecoar o sub.
    const owner = UUID.safeParse(ownerSub);
    if (!owner.success) {
      throw new NotFoundException(ACCOUNT_NOT_FOUND);
    }
    const userId = owner.data;

    await this.db.transaction(async (tx) => {
      // C2 (ADR-001 NFR-02): a conexão de runtime já é a role de login
      // NOSUPERUSER/NOBYPASSRLS membro de cliente_app_role — sem SET ROLE. O
      // sujeito vai para o GUC por transação para a policy `accounts_own`
      // (003). GUC ausente = default-deny; nunca 42501 por falta de grant.
      await tx.execute(sql`SELECT set_config('app.cliente_sub', ${userId}, true)`);

      const owned = await tx
        .select({ id: accounts.id })
        .from(accounts)
        .where(and(eq(accounts.id, accountId), eq(accounts.userId, userId)))
        .limit(1);

      if (owned.length === 0) {
        throw new NotFoundException(ACCOUNT_NOT_FOUND);
      }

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
    });
  }
}
