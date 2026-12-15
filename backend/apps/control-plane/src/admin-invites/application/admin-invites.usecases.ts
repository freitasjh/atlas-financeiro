import {
  AdminInviteError,
  AuthProviderError,
  inviteFailed,
  rateLimited,
} from '../domain/errors';
import { assertValidInviteEmail, assertValidTargetUserId, isAuthUserNotFound } from '../domain/policy';
import type { AdminAuthPort, AdminInviteRepository } from '../domain/ports';
import type { InviteDeletionResult, InviteResult } from '../domain/types';

/**
 * Casos de uso de convite/exclusão. Ordem do POST = ordem da borda
 * (resolve → cota → convite se novo → registro), com a fronteira partida
 * declarada: o provedor de Auth não entra na transação do banco, e a
 * falha do registro compensa apagando só o órfão criado neste pedido.
 * Erro cru de adapter vira o 500 nomeado do módulo (nunca vaza detalhe).
 */
export class AdminInvitesUseCases {
  constructor(
    private readonly invites: AdminInviteRepository,
    private readonly auth: AdminAuthPort,
  ) {}

  private async guard<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof AdminInviteError) throw error;
      throw inviteFailed();
    }
  }

  async invite(actor: string, emailRaw: string): Promise<InviteResult> {
    const email = assertValidInviteEmail(emailRaw);
    return this.guard(async () => {
      const existingUserId = await this.invites.resolveEmail(email);

      if (existingUserId === null) {
        // Cota pré-check só no caminho novo: retry de existente é no-op no
        // registro e nunca vira 429 por cota já consumida pelo mesmo pedido.
        const remaining = await this.invites.remainingQuota(actor);
        if (remaining <= 0) throw rateLimited();
      }

      let userId: string;
      let created: boolean;
      if (existingUserId !== null) {
        userId = existingUserId;
        created = false;
      } else {
        created = true;
        try {
          userId = await this.auth.inviteUserByEmail(email);
        } catch (error) {
          if (error instanceof AdminInviteError) throw error;
          throw inviteFailed(502);
        }
      }

      try {
        await this.invites.recordInvite(actor, userId);
      } catch (error) {
        if (created) {
          try {
            await this.auth.deleteUser(userId);
          } catch {
            // Compensação best-effort como no legado; a resposta já é fail-closed.
          }
        }
        if (error instanceof AdminInviteError) throw error;
        throw inviteFailed();
      }

      return { userId, state: created ? 'invited' : 'existing' } as InviteResult;
    });
  }

  async deleteInvitedUser(actor: string, targetUserIdRaw: string): Promise<InviteDeletionResult> {
    const targetUserId = assertValidTargetUserId(targetUserIdRaw);
    return this.guard(async () => {
      const outcome = await this.invites.cancelInvite(actor, targetUserId);
      if (outcome === 'none') throw inviteFailed();

      // Cancel autorizado (nova trilha) ou continuação pós-parcial: só então
      // o provedor é chamado. Usuário ausente é sucesso idempotente.
      try {
        await this.auth.deleteUser(targetUserId);
      } catch (error) {
        if (error instanceof AdminInviteError) throw error;
        if (isAuthUserNotFound(error)) return { ok: true } as InviteDeletionResult;
        if (error instanceof AuthProviderError) throw inviteFailed();
        throw inviteFailed();
      }
      return { ok: true } as InviteDeletionResult;
    });
  }
}
