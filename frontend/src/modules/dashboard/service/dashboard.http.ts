import {
  dashboardKpisEnvelope,
  fieldErrorEnvelopeSchema,
  type DashboardKpisResponse,
} from '@/contract/v1'
import { fetchWithAuth } from '@/session/session'

// Mesma resolução de base de accounts/categories (`session.ts` mantém API_BASE
// privado). Nenhum token é montado aqui: `fetchWithAuth` injeta o Bearer.
const API_BASE =
  (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ??
  (import.meta.env.DEV ? 'http://localhost:3001' : '')
const DASHBOARD_URL = `${API_BASE}/dashboard`

/** 400 do contrato: nomeia o campo sem ecoar a mensagem crua do corpo. */
export class DashboardFieldError extends Error {
  readonly field: string

  constructor(field: string) {
    super(`invalid-field:${field}`)
    this.name = 'DashboardFieldError'
    this.field = field
  }
}

async function safeJson(response: Response): Promise<unknown> {
  try {
    return await response.json()
  } catch {
    return null
  }
}

async function throwForStatus(response: Response): Promise<never> {
  if (response.status === 401) throw new Error('login-required')
  if (response.status === 400) {
    const parsed = fieldErrorEnvelopeSchema.safeParse(await safeJson(response))
    if (parsed.success) throw new DashboardFieldError(parsed.data.field)
    throw new Error('invalid-field')
  }
  if (response.status === 404) throw new Error('dashboard-not-found')
  if (response.status === 503) throw new Error('dashboard-kpis-unavailable')
  throw new Error(`dashboard-failed:${response.status}`)
}

/** `GET /dashboard/kpis` — envelope v1 validado; nenhum parâmetro na rota. */
export async function getDashboardKpis(): Promise<DashboardKpisResponse> {
  const response = await fetchWithAuth(`${DASHBOARD_URL}/kpis`, { method: 'GET' })
  if (!response.ok) await throwForStatus(response)
  return dashboardKpisEnvelope.parse(await response.json()).data
}
