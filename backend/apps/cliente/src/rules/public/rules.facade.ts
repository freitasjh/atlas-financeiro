import type { ListRulesUseCase } from '../application/list-rules.usecase';
import type { RuleItem } from '../domain/types';

/**
 * API pública do módulo `rules`: única superfície importável por outros
 * módulos. Nenhum tipo de adapter sai daqui.
 */
export class RulesFacade {
  constructor(private readonly listRules: ListRulesUseCase) {}

  list(ownerSub: string): Promise<RuleItem[]> {
    return this.listRules.execute(ownerSub);
  }
}
