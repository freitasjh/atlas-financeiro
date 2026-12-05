// LEGADO DECLARADO (RF-03): `rules` continua no cliente antigo, isolado fora
// dos 2 hooks migrados. Dívida nomeada na SPEC — não é isolamento em produção.
import { supabase } from '@/lib/supabase'
import type { RuleLike } from '@/lib/rules/applyRules'

export interface LegacyRuleRow {
  keyword: string
  target_category_id: string | null
  priority: number
}

export function toLegacyRules(rows: LegacyRuleRow[]): RuleLike[] {
  const rules: RuleLike[] = []
  for (const row of rows) {
    if (!row.keyword || !row.target_category_id) continue
    rules.push({
      keyword: row.keyword,
      category_id: row.target_category_id,
      priority: row.priority,
    })
  }
  return rules
}

export async function loadLegacyRules(): Promise<RuleLike[]> {
  const { data, error } = await supabase
    .from('rules')
    .select('keyword,target_category_id,priority')
    .order('priority')
  if (error || !data) return []
  return toLegacyRules(data as LegacyRuleRow[])
}
