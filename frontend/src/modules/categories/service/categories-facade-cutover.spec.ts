import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CategoryResponse } from '@/contract/v1'

// RF-02 — fachada congelada: mesmas exportações/assinaturas, delegando ao
// cliente v1. Nenhum literal do cliente herdado neste arquivo de guarda.

const session = vi.hoisted(() => ({ fetchWithAuth: vi.fn() }))
vi.mock('@/session/session', () => session)

import * as http from './categories.http'
import * as facade from './categories.service'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../..')
const ID = '3f2504e0-4f89-41d3-9a0c-0305e82c3301'

const response = (over: Partial<CategoryResponse> = {}): CategoryResponse => ({
  id: ID,
  name: 'Mercado',
  type: 'expense',
  color: '#ff0000',
  usageCount: 2,
  ...over,
})

function stub(status: number, body?: unknown): void {
  session.fetchWithAuth.mockResolvedValueOnce({
    status,
    ok: status >= 200 && status < 300,
    json: async () => body,
  })
}

function requestBody(call = 0): Record<string, unknown> {
  return JSON.parse(String(session.fetchWithAuth.mock.calls[call]?.[1]?.body)) as Record<string, unknown>
}

beforeEach(() => {
  session.fetchWithAuth.mockReset()
})

describe('RF-02 — API pública preservada', () => {
  it('expõe as 11 exportações congeladas e reexporta a classe única do client', () => {
    for (const name of [
      'listCategories',
      'createCategory',
      'updateCategory',
      'deleteCategory',
      'countCategoryUsage',
      'countCategoriesUsage',
      'CategoryInUseError',
      'CategorySystemProtectedError',
    ]) {
      expect(facade, name).toHaveProperty(name)
    }
    expect(facade.CategoryInUseError).toBe(http.CategoryInUseError)
    expect(new facade.CategoryInUseError(3)).toBeInstanceOf(http.CategoryInUseError)
    expect(new facade.CategorySystemProtectedError().message).toBe('category-system-protected')
  })

  it('a fachada delega ao client e não contém a dívida herdada', () => {
    const source = readFileSync(resolve(ROOT, 'frontend/src/modules/categories/service/categories.service.ts'), 'utf8')
    const legacy = ['supa', 'base'].join('')
    expect(source).toContain("from './categories.http'")
    expect(source.toLowerCase().includes(`${legacy}.from`)).toBe(false)
    expect(source.toLowerCase().includes(`${legacy}.auth`)).toBe(false)
  })
})

describe('RF-01/RF-02 — delegação com adapter completo', () => {
  it('lista preenche todas as colunas da CategoryRow legada', async () => {
    stub(200, { version: 'v1', data: [response({ name: 'Zebra' }), response({ id: '11111111-1111-4111-8111-111111111111', name: 'Alfa', color: null })] })
    const rows = await facade.listCategories()
    expect(rows.map((r) => r.name)).toEqual(['Alfa', 'Zebra'])
    expect(rows[0]).toEqual({
      id: '11111111-1111-4111-8111-111111111111',
      user_id: '',
      parent_id: null,
      name: 'Alfa',
      type: 'expense',
      icon_code: null,
      color_hex: null,
      spending_limit_cents: 0,
      created_at: '',
    })
  })

  it('cria sem enviar dono e devolve a linha adaptada', async () => {
    stub(201, { version: 'v1', data: response() })
    const row = await facade.createCategory({ name: ' Mercado ', type: 'expense', color: '#ff0000' })
    expect(requestBody()).toEqual({ name: 'Mercado', type: 'expense', color: '#ff0000' })
    expect(requestBody()).not.toHaveProperty('user_id')
    expect(row.color_hex).toBe('#ff0000')
  })

  it('edita e exclui pelos verbos do contrato', async () => {
    stub(200, { version: 'v1', data: response({ name: 'Mercado 2' }) })
    await expect(facade.updateCategory(ID, { name: 'Mercado 2' })).resolves.toMatchObject({ name: 'Mercado 2' })
    expect(String(session.fetchWithAuth.mock.calls[0]?.[1]?.method)).toBe('PATCH')

    stub(204)
    await expect(facade.deleteCategory(ID)).resolves.toBeUndefined()
    expect(String(session.fetchWithAuth.mock.calls[1]?.[1]?.method)).toBe('DELETE')
  })

  it('contagem unitária usa /usage; o dono recebido é apenas compatibilidade', async () => {
    stub(200, { version: 'v1', data: { usageCount: 5 } })
    await expect(facade.countCategoryUsage(ID, 'u1')).resolves.toBe(5)
    expect(String(session.fetchWithAuth.mock.calls[0]?.[0])).toMatch(/\/categories\/[^/]+\/usage$/)
  })
})

describe('RF-06 — contagem em lote sem endpoint novo', () => {
  it('deriva o mapa de UMA GET /categories e ignora ids ausentes', async () => {
    stub(200, { version: 'v1', data: [response({ usageCount: 4 }), response({ id: '11111111-1111-4111-8111-111111111111', name: 'Outra', usageCount: 0 })] })
    const counts = await facade.countCategoriesUsage([ID, 'ausente'])
    expect(counts).toEqual(new Map([[ID, 4]]))
    expect(session.fetchWithAuth).toHaveBeenCalledTimes(1)
  })

  it('ids vazios não consultam a rede', async () => {
    await expect(facade.countCategoriesUsage([])).resolves.toEqual(new Map())
    expect(session.fetchWithAuth).not.toHaveBeenCalled()
  })
})

describe('RF-05 — erros legíveis sem corpo cru', () => {
  it('409 preserva instanceof e usageCount', async () => {
    stub(409, { version: 'v1', error: 'category-in-use', usageCount: 3 })
    const err = await facade.deleteCategory(ID).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(facade.CategoryInUseError)
    expect((err as facade.CategoryInUseError).usageCount).toBe(3)
  })

  it('503 propaga como UsageSourceMissingError, nunca como contagem 0', async () => {
    stub(503, { statusCode: 503, message: 'usage-source-missing' })
    await expect(facade.countCategoryUsage(ID)).rejects.toMatchObject({
      name: 'UsageSourceMissingError',
      reason: 'usage-source-missing',
    })
    expect(session.fetchWithAuth).toHaveBeenCalledTimes(1)
  })
})
