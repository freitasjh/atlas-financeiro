import type { CategoryResponse } from '@/contract/v1'
import type { CategoryRow } from '../model/category.adapter'
import type { CategoryInput, CategoryPatchInput } from '../model/category'
import {
  createCategory as httpCreate,
  deleteCategory as httpDelete,
  getCategoryUsage,
  listCategories as httpList,
  updateCategory as httpUpdate,
} from './categories.http'

// RF-01/RF-02 — API pública congelada: mesmas assinaturas e retornos, agora
// delegando ao cliente HTTP. Rollback aditivo não apaga esta substituta.

export type { CategoryRow } from '../model/category.adapter'

export {
  CategoryFieldError,
  CategoryInUseError,
  UsageSourceMissingError,
  type UsageSourceMissingReason,
} from './categories.http'
export type { CategoryInput, CategoryPatchInput } from '../model/category'

/** Compatibilidade: o contrato v1 não tem `is_system`; classe sem efeito. */
export class CategorySystemProtectedError extends Error {
  constructor() {
    super('category-system-protected')
    this.name = 'CategorySystemProtectedError'
  }
}

/** CategoryResponse (v1) → CategoryRow legada. `user_id` é sentinela, nunca dono. */
function toRow(response: CategoryResponse): CategoryRow {
  return {
    id: response.id,
    user_id: '',
    parent_id: null,
    name: response.name,
    type: response.type,
    icon_code: null,
    color_hex: response.color,
    spending_limit_cents: 0,
    created_at: '',
  } as CategoryRow
}

/** Lista ordenada por nome, como no contrato legado (pt-BR). */
export async function listCategories(): Promise<CategoryRow[]> {
  const rows = await httpList()
  return rows
    .map(toRow)
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
}

export async function createCategory(input: CategoryInput): Promise<CategoryRow> {
  return toRow(await httpCreate(input))
}

export async function updateCategory(id: string, patch: CategoryPatchInput): Promise<CategoryRow> {
  return toRow(await httpUpdate(id, patch))
}

export async function deleteCategory(id: string): Promise<void> {
  await httpDelete(id)
}

/** Dono é resolvido no backend; `userId` existe só para compatibilidade. */
export async function countCategoryUsage(_categoryId: string, _userId?: string): Promise<number> {
  return getCategoryUsage(_categoryId)
}

/** Mapa derivado de UMA GET /categories — sem endpoint de lote inventado. */
export async function countCategoriesUsage(categoryIds: string[]): Promise<Map<string, number>> {
  if (categoryIds.length === 0) return new Map()
  const wanted = new Set(categoryIds)
  const counts = new Map<string, number>()
  for (const response of await httpList()) {
    if (wanted.has(response.id)) counts.set(response.id, response.usageCount)
  }
  return counts
}
