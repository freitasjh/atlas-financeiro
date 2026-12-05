import {
  categoryEnvelope,
  categoryInUseEnvelope,
  categoryListEnvelope,
  categoryUsageEnvelope,
  createCategoryRequest,
  fieldErrorEnvelopeSchema,
  updateCategoryRequest,
  type CategoryResponse,
  type CategoryType,
  type CreateCategoryRequest,
  type UpdateCategoryRequest,
} from '@/contract/v1'
import { fetchWithAuth } from '@/session/session'
import type { CategoryView } from '../model/category.adapter'

// RF-08 — cliente HTTP v1 das 5 operações congeladas (SPEC §5.4) em SOMBRA.
// Nada aqui fia store/tela: a ativação exige HITL de cutover (ADR §9) e a
// fatia de `transactions` (R3). Tipagem exclusivamente por `@/contract/v1`;
// nenhum tipo do schema `public` do banco atravessa esta borda.
// Desvio do contrato: `fetchOwned` não tem rota no contrato congelado; posse é
// validada no servidor (404) e a leitura unitária exposta é `GET /categories/:id/usage`.

// `session.ts` mantém `API_BASE` privado; espelhamos a mesma resolução
// (env → dev :3001 → same-origin) como em `accounts.service.ts`.
const API_BASE =
  (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ??
  (import.meta.env.DEV ? 'http://localhost:3001' : '')
const CATEGORIES_URL = `${API_BASE}/categories`

/** 409 do contrato: uso > 0 e a categoria permanece (RF-05). */
export class CategoryInUseError extends Error {
  readonly usageCount: number

  constructor(usageCount: number) {
    super('category-in-use')
    this.name = 'CategoryInUseError'
    this.usageCount = usageCount
  }
}

/** 400 do contrato: `fieldErrorEnvelopeSchema` nomeia o campo rejeitado. */
export class CategoryFieldError extends Error {
  readonly field: string

  constructor(field: string, _message: string) {
    // Nomeia o campo sem ecoar a mensagem crua do corpo (RF-05/NFR-03).
    super(`invalid-field:${field}`)
    this.name = 'CategoryFieldError'
    this.field = field
  }
}

/** 503 do contrato (SPEC §5.5): fonte de uso ausente é fail-closed. Corpo com
 *  `message === 'usage-source-missing'` preserva o motivo; qualquer outro 503
 *  vira `usage-source-unavailable` — nunca contagem 0. */
export type UsageSourceMissingReason = 'usage-source-missing' | 'usage-source-unavailable'

export class UsageSourceMissingError extends Error {
  readonly reason: UsageSourceMissingReason

  constructor(reason: UsageSourceMissingReason) {
    super(reason)
    this.name = 'UsageSourceMissingError'
    this.reason = reason
  }
}

interface SendOptions {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  body?: unknown
}

async function send(path: string, options: SendOptions): Promise<Response> {
  // Auth via wrapper: injeta o Bearer, tenta 1 refresh em 401 e limpa em
  // 401 persistente. Sem Authorization manual aqui.
  const headers: Record<string, string> = {}
  if (options.body !== undefined) headers['Content-Type'] = 'application/json'

  return fetchWithAuth(`${CATEGORIES_URL}${path}`, {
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

async function throwForStatus(response: Response): Promise<never> {
  if (response.status === 401) {
    // O wrapper já tentou 1 refresh e limpou em 401 persistente.
    throw new Error('login-required')
  }
  if (response.status === 400) {
    const parsed = fieldErrorEnvelopeSchema.safeParse(await safeJson(response))
    if (parsed.success) throw new CategoryFieldError(parsed.data.field, parsed.data.message)
    throw new Error('invalid-field')
  }
  if (response.status === 404) throw new Error('category-not-found')
  if (response.status === 409) {
    const parsed = categoryInUseEnvelope.safeParse(await safeJson(response))
    if (parsed.success) throw new CategoryInUseError(parsed.data.usageCount)
    throw new Error('category-in-use')
  }
  if (response.status === 503) {
    // SPEC §5.5: 503 é distinguido pelo corpo antes do fallback genérico.
    const body = (await safeJson(response)) as { message?: unknown } | null
    throw new UsageSourceMissingError(
      body?.message === 'usage-source-missing' ? 'usage-source-missing' : 'usage-source-unavailable',
    )
  }
  throw new Error(`categories-failed:${response.status}`)
}

/** `GET /categories` — lista ordenada por `name` no servidor. */
export async function listCategories(): Promise<CategoryResponse[]> {
  const response = await send('', { method: 'GET' })
  if (!response.ok) await throwForStatus(response)
  return categoryListEnvelope.parse(await response.json()).data
}

/** `GET /categories/:id/usage` — contagem de uso no servidor. */
export async function getCategoryUsage(id: string): Promise<number> {
  const response = await send(`/${encodeURIComponent(id)}/usage`, { method: 'GET' })
  if (!response.ok) await throwForStatus(response)
  return categoryUsageEnvelope.parse(await response.json()).data.usageCount
}

/** `POST /categories` — 201 com `categoryEnvelope`. */
export async function createCategory(input: CreateCategoryRequest): Promise<CategoryResponse> {
  const request = createCategoryRequest.parse(input)
  const response = await send('', { method: 'POST', body: request })
  if (!response.ok) await throwForStatus(response)
  return categoryEnvelope.parse(await response.json()).data
}

/** `PATCH /categories/:id` — 200 com `categoryEnvelope`. */
export async function updateCategory(
  id: string,
  patch: UpdateCategoryRequest,
): Promise<CategoryResponse> {
  const request = updateCategoryRequest.parse(patch)
  const response = await send(`/${encodeURIComponent(id)}`, { method: 'PATCH', body: request })
  if (!response.ok) await throwForStatus(response)
  return categoryEnvelope.parse(await response.json()).data
}

/** `DELETE /categories/:id` — 204 sem corpo; 409 carrega `usageCount`. */
export async function deleteCategory(id: string): Promise<void> {
  const response = await send(`/${encodeURIComponent(id)}`, { method: 'DELETE' })
  if (!response.ok) await throwForStatus(response)
}

/**
 * Projeção parcial (id/name/type/color_hex), não a `CategoryRow` legada.
 * Compatível com a fiação futura; sem tipos do schema `public` — a borda só
 * conhece o contrato v1.
 */
export interface CategoryRowProjection {
  id: string
  name: string
  type: CategoryType
  color_hex: string | null
}

/** `color` (v1) → `color_hex` (coluna legada) numa projeção parcial. */
export function categoryResponseToRowProjection(
  response: CategoryResponse,
): CategoryRowProjection {
  return {
    id: response.id,
    name: response.name,
    type: response.type,
    color_hex: response.color,
  }
}

/** Contrato de UI do adapter; `isSystem` é sempre false no modelo plano v1. */
export function categoryResponseToView(response: CategoryResponse): CategoryView {
  return {
    id: response.id,
    name: response.name,
    type: response.type,
    color: response.color,
    isSystem: false,
    usageCount: response.usageCount,
  }
}
