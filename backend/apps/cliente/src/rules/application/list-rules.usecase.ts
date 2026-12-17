import { assertOwnerSub } from '../domain/owner';
import type { RulesReadPort } from '../domain/ports';
import type { RuleItem } from '../domain/types';

/** Caso de uso da fatia: listar as regras do dono autenticado. */
export class ListRulesUseCase {
  constructor(private readonly rules: RulesReadPort) {}

  execute(ownerSub: string): Promise<RuleItem[]> {
    return this.rules.listByOwner(assertOwnerSub(ownerSub));
  }
}
