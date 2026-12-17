/** Rótulo fixo de falha: sem id, sem PII, sem eco do `sub` recebido. */
export const RULES_NOT_FOUND = 'rules-not-found';

export class RulesNotFoundError extends Error {
  constructor() {
    super(RULES_NOT_FOUND);
    this.name = 'RulesNotFoundError';
  }
}
