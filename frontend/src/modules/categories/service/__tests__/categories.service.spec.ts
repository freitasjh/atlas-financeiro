import { beforeEach, describe, expect, it, vi } from 'vitest'

// DEBT-SUPABASE (inventário): este arquivo era o spec do service legado;
// agora congela o comportamento da fachada já fiada ao cliente HTTP v1.

const session = vi.hoisted(() => ({ fetchWithAuth: vi.fn() }))
vi.mock('@/session/session', () => session)

import { listCategories, CategoryInUseError, countCategoriesUsage } from '../categories.service'

const ID = '3f2504e0-4f89-41d3-9a0c-0305e82c3301'

function stub(status: number, body?: unknown): void {
  session.fetchWithAuth.mockResolvedValueOnce({
    status,
    ok: status >= 200 && status < 300,
    json: async () => body,
  })
}

beforeEach(() => session.fetchWithAuth.mockReset())

describe('fachada categories.service após o cutover', () => {
  it('lista via contrato v1 e adapta para a CategoryRow legada', async () => {
    stub(200, {
      version: 'v1',
      data: [{ id: ID, name: ' Mercado ', type: 'expense', color: null, usageCount: 0 }],
    })
    const rows = await listCategories()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ id: ID, name: 'Mercado', user_id: '', color_hex: null })
  })

  it('409 é a classe única da fachada', async () => {
    stub(409, { version: 'v1', error: 'category-in-use', usageCount: 2 })
    const err = await import('../categories.service').then((m) =>
      m.deleteCategory(ID).catch((e: unknown) => e),
    )
    expect(err).toBeInstanceOf(CategoryInUseError)
  })

  it('contagens em lote vêm da lista', async () => {
    stub(200, {
      version: 'v1',
      data: [{ id: ID, name: 'Mercado', type: 'expense', color: null, usageCount: 3 }],
    })
    await expect(countCategoriesUsage([ID])).resolves.toEqual(new Map([[ID, 3]]))
    expect(session.fetchWithAuth).toHaveBeenCalledTimes(1)
  })
})
