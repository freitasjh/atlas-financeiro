import type { RuleItem } from './types';

/**
 * Port de leitura do módulo: implementado pelo adapter PG.
 * O dono é sempre o `Principal.sub` já autenticado, nunca vindo do payload.
 */
export interface RulesReadPort {
  listByOwner(ownerSub: string): Promise<RuleItem[]>;
}
