// budgets-nest RF-06 — única borda HTTP de orçamentos. Dono vem de
// `fetchWithAuth`; nenhum user_id/tenant_id/id entra no request. Envelopes v1
// reais são autoridade; gasto já vem agregado do servidor (`spentCents`).
import {
  budgetConflictEnvelope,
  budgetEnvelope,
  budgetListEnvelope,
  createBudgetRequest,
  fieldErrorEnvelopeSchema,
  listBudgetsQuery,
  updateBudgetRequest,
  type BudgetEnvelope,
  type BudgetItem,
  type BudgetListItem,
  type CreateBudgetRequest,
  type UpdateBudgetRequest,
} from '@/contract/v1'
import { fetchWithAuth } from '@/session/session'
import type { ZodType } from 'zod'

const API_BASE =
  (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ??
  (import.meta.env.DEV ? 'http://localhost:3001' : '')
const BUDGETS_URL = `${API_BASE}/budgets`

/** 409 tipado — autoridade é o `error: 'budget-conflict'` do envelope. */
export class BudgetAlreadyExistsError extends Error {
  constructor() {
    super('budget-already-exists')
    this.name = 'BudgetAlreadyExistsError'
  }
}

/** 400 — nomeia o campo sem ecoar a mensagem crua do servidor. */
export class BudgetFieldError extends Error {
  readonly field: string

  constructor(field: string, _message: string) {
    super(`invalid-field:${field}`)
    this.name = 'BudgetFieldError'
    this.field = field
  }
}

interface SendOptions {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  body?: unknown
}

async function send(path: string, options: SendOptions): Promise<Response> {
  const headers: Record<string, string> = {}
  if (options.body !== undefined) headers['Content-Type'] = 'application/json'
  return fetchWithAuth(`${BUDGETS_URL}${path}`, {
    method: options.method,
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  })
}

async function safeJson(response: Response): Promise<unknown> {
  try {
    return await response.json()
  } catch {
    return null
  }
}

function parse<T>(schema: ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body)
  if (!result.success) throw new Error('invalid-envelope')
  return result.data
}

async function throwForStatus(response: Response): Promise<never> {
  if (response.status === 401) throw new Error('login-required')
  if (response.status === 400) {
    const parsed = fieldErrorEnvelopeSchema.safeParse(await safeJson(response))
    throw new BudgetFieldError(parsed.success ? parsed.data.field : 'body', '')
  }
  if (response.status === 404) throw new Error('budget-not-found')
  if (response.status === 409) {
    const parsed = budgetConflictEnvelope.safeParse(await safeJson(response))
    if (parsed.success) throw new BudgetAlreadyExistsError()
    throw new Error('budget-conflict')
  }
  throw new Error(`budgets-failed:${response.status}`)
}

async function readEnvelope(response: Response): Promise<BudgetEnvelope> {
  return parse(budgetEnvelope, await safeJson(response))
}

/** GET /budgets?month — envelope único com tetos + spentCents. */
export async function listBudgetsHttp(month: string): Promise<BudgetListItem[]> {
  const query = listBudgetsQuery.parse({ month })
  const response = await send(`?month=${encodeURIComponent(query.month)}`, { method: 'GET' })
  if (!response.ok) await throwForStatus(response)
  return parse(budgetListEnvelope, await safeJson(response)).data
}

/** POST /budgets — 201 com budgetEnvelope. */
export async function createBudgetHttp(input: CreateBudgetRequest): Promise<BudgetItem> {
  const response = await send('', { method: 'POST', body: createBudgetRequest.parse(input) })
  if (!response.ok) await throwForStatus(response)
  return (await readEnvelope(response)).data
}

/** PATCH /budgets/:id — 200 com budgetEnvelope. */
export async function updateBudgetHttp(id: string, patch: UpdateBudgetRequest): Promise<BudgetItem> {
  const response = await send(`/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: updateBudgetRequest.parse(patch),
  })
  if (!response.ok) await throwForStatus(response)
  return (await readEnvelope(response)).data
}

/** DELETE /budgets/:id — 204 sem corpo. */
export async function deleteBudgetHttp(id: string): Promise<void> {
  const response = await send(`/${encodeURIComponent(id)}`, { method: 'DELETE' })
  if (!response.ok) await throwForStatus(response)
}
