/**
 * Formas do domínio de convite/exclusão (espelho dos corpos vigentes).
 * Tipos puros: nenhum import de framework, driver ou banco.
 */

export type InviteState = 'invited' | 'existing';

export interface InviteResult {
  readonly userId: string;
  readonly state: InviteState;
}

export interface InviteDeletionResult {
  readonly ok: true;
}

/** Desfecho da trilha de cancelamento na escrita transacional. */
export type CancelOutcome = 'canceled' | 'continued' | 'none';

/** Desfecho do registro do convite na escrita transacional. */
export type RecordOutcome = 'recorded' | 'noop';
