import { beforeEach, describe, expect, it, vi } from 'vitest'

// RF-05 — erros 400/401/404/409/503 pela fachada pública, sem corpo cru/PII.
const session = vi.hoisted(() => ({ fetchWithAuth: vi.fn() }))
vi.mock('@/session/session', () => session)

import {
  CategoryFieldError,
  CategoryInUseError,
  UsageSourceMissingError,
  countCategoryUsage,
  createCategory,
  deleteCategory,
  listCategories,
  updateCategory,
} from './categories.service'

const ID = '3f2504e0-4f89-41d3-9a0c-0305e82c3301'

function stub(status: number, body?: unknown): void {
  session.fetchWithAuth.mockResolvedValueOnce({
    status,
    ok: status >= 200 && status < 300,
    json: async () => body,
  })
}

beforeEach(() => session.fetchWithAuth.mockReset())

describe('RF-05 — mapeamento de falhas sem vazar detalhe técnico', () => {
  it('400 nomeia o campo e não repete o corpo', async () => {
    stub(400, { version: 'v1', field: 'name', message: 'obrigatório' })
    const err = await createCategory({ name: 'x', type: 'expense' }).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(CategoryFieldError)
    expect((err as CategoryFieldError).field).toBe('name')
    expect((err as Error).message).not.toContain('obrigatório')
  })

  it('401 vira login-required e não expõe sub', async () => {
    stub(401, { message: 'jwt sub 123', statusCode: 401 })
    await expect(listCategories()).rejects.toThrow('login-required')
  })

  it('404 vira category-not-found sem ecoar o id', async () => {
    stub(404, { message: `not found: ${ID}`, statusCode: 404 })
    const err = await updateCategory(ID, { name: 'X' }).catch((e: unknown) => e)
    expect((err as Error).message).toBe('category-not-found')
    expect((err as Error).message).not.toContain(ID)
  })

  it('409 abre contagem tipada na fachada', async () => {
    stub(409, { version: 'v1', error: 'category-in-use', usageCount: 7 })
    const err = await deleteCategory(ID).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(CategoryInUseError)
    expect((err as CategoryInUseError).usageCount).toBe(7)
  })

  it('503 fail-closed: razão preservada e nunca contagem 0', async () => {
    stub(503, { statusCode: 503, message: 'Service Unavailable' })
    const err = await countCategoryUsage(ID).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(UsageSourceMissingError)
    expect((err as UsageSourceMissingError).reason).toBe('usage-source-unavailable')
    expect((err as unknown as { usageCount?: number }).usageCount).toBeUndefined()
  })
})
