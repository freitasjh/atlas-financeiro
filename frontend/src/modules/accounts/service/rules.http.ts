// rules-nest RF-07 — única borda HTTP de regras de OFX. O dono vem do Bearer
// de `fetchWithAuth`; nenhum user_id/tenant_id entra no request. O envelope v1
// real é a autoridade do shape; erro HTTP/rede/payload vira fallback vazio
// honesto (o staging nunca inventa regra).
import { ruleListEnvelope, type RuleItem } from '@/contract/v1'
import { API_BASE, fetchWithAuth } from '@/session/session'

const RULES_URL = `${API_BASE}/rules`

export async function listRulesHttp(): Promise<RuleItem[]> {
  try {
    const response = await fetchWithAuth(RULES_URL, { method: 'GET' })
    if (!response.ok) return []
    const parsed = ruleListEnvelope.safeParse(await response.json())
    return parsed.success ? parsed.data.data : []
  } catch {
    return []
  }
}
