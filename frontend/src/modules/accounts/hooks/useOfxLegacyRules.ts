// Regras de OFX via Nest (`GET /rules`, contrato v1). O dono é do servidor:
// a resposta já vem filtrada por `Principal.sub`; o browser só mapeia para a
// forma que o staging puro (`applyRules`) entende.
import type { RuleItem } from '@/contract/v1'
import type { RuleLike } from '@/lib/rules/applyRules'
import { listRulesHttp } from '../service/rules.http'

/** Mapeia o item v1 para `RuleLike`; ordem determinística (priority, keyword, categoria). */
export function toLegacyRules(rows: RuleItem[]): RuleLike[] {
  const rules: RuleLike[] = []
  for (const row of rows) {
    if (!row.keyword || !row.targetCategoryId) continue
    rules.push({
      keyword: row.keyword,
      category_id: row.targetCategoryId,
      priority: row.priority,
    })
  }
  return rules.sort(
    (a, b) =>
      a.priority - b.priority ||
      a.keyword.localeCompare(b.keyword) ||
      a.category_id.localeCompare(b.category_id),
  )
}

export async function loadLegacyRules(): Promise<RuleLike[]> {
  return toLegacyRules(await listRulesHttp())
}
