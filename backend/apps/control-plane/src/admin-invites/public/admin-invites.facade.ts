import type { AdminInvitesUseCases } from '../application/admin-invites.usecases';

/**
 * API pública do módulo `admin-invites`: única superfície importável por
 * outros módulos. Nenhum tipo de adapter sai daqui.
 */
export class AdminInvitesFacade {
  constructor(private readonly usecases: AdminInvitesUseCases) {}

  invite(actor: string, email: string) {
    return this.usecases.invite(actor, email);
  }

  deleteInvitedUser(actor: string, userId: string) {
    return this.usecases.deleteInvitedUser(actor, userId);
  }
}
