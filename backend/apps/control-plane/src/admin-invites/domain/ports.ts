import type { CancelOutcome, RecordOutcome } from './types';

/**
 * Ports do módulo. `actor` é sempre o `Principal.sub` já autorizado pelo
 * guard; nunca vem do payload. O port de banco concentra a leitura/escrita
 * transacional; o port Auth concentra o provedor externo.
 */
export interface AdminInviteRepository {
  resolveEmail(email: string): Promise<string | null>;
  remainingQuota(actor: string): Promise<number>;
  recordInvite(actor: string, targetUserId: string): Promise<RecordOutcome>;
  cancelInvite(actor: string, targetUserId: string): Promise<CancelOutcome>;
}

export interface AdminAuthPort {
  inviteUserByEmail(email: string): Promise<string>;
  deleteUser(userId: string): Promise<void>;
}
