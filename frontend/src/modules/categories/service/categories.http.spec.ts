import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// RF-08 — cliente HTTP v1 em sombra. TDD FIRST: este arquivo existe antes do
// cliente; cada operação fixa rota/verbo/payload e o mapeamento de 401/404/
// 409/400 do contrato congelado (SPEC §5.4). Nada aqui fia store ou tela.

const sessionMocks = vi.hoisted(() => ({
  fetchWithAuth: vi.fn(),
}))
vi.mock('@/session/session', () => sessionMocks)

import type { CategoryResponse } from '@/contract/v1'

import {
  CategoryFieldError,
  CategoryInUseError,
  UsageSourceMissingError,
  categoryResponseToRowProjection,
  categoryResponseToView,
  createCategory,
  deleteCategory,
  getCategoryUsage,
  listCategories,
  updateCategory,
} from './categories.http'

const ID = '3f2504e0-4f89-41d3-9a0c-0305e82c3301'

const category: CategoryResponse = {
  id: ID,
  name: 'Alimentação',
  type: 'expense',
  color: '#ff0000',
  usageCount: 2,
}

const fetchMock = vi.fn()

let authHeader: string | null = 'Bearer token-1'

function stub(status: number, body?: unknown): void {
  fetchMock.mockResolvedValueOnce({
    status,
    ok: status >= 200 && status < 300,
    json: async () => body,
  })
}

function urlOf(callIndex = 0): string {
  return String(fetchMock.mock.calls[callIndex]?.[0])
}

function initOf(callIndex = 0): RequestInit {
  return (fetchMock.mock.calls[callIndex]?.[1] ?? {}) as RequestInit
}

function headersOf(callIndex = 0): Record<string, string> {
  return (initOf(callIndex).headers ?? {}) as Record<string, string>
}

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  // Emula o wrapper real: injeta o Bearer e delega ao fetch (o retry em 401
  // vive em `session.test.ts`; aqui a borda é a chamada com auth).
  sessionMocks.fetchWithAuth.mockReset()
  sessionMocks.fetchWithAuth.mockImplementation(
    (url: string, init: RequestInit = {}) =>
      fetchMock(url, {
        credentials: 'omit',
        ...init,
        headers: {
          ...((init.headers ?? {}) as Record<string, string>),
          ...(authHeader ? { Authorization: authHeader } : {}),
        },
      }),
  )
  authHeader = 'Bearer token-1'
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('categories.http — transporte conforme o contrato v1', () => {
  it('lista com GET /categories, Authorization e credentials omit', async () => {
    stub(200, { version: 'v1', data: [category] })

    await expect(listCategories()).resolves.toEqual([category])

    expect(urlOf()).toMatch(/\/categories$/)
    expect(initOf().method).toBe('GET')
    expect(initOf().credentials).toBe('omit')
    expect(headersOf().Authorization).toBe('Bearer token-1')
    expect(headersOf()['Content-Type']).toBeUndefined()
  })

  it('omite Authorization quando não há sessão em memória', async () => {
    authHeader = null
    stub(200, { version: 'v1', data: [] })

    await expect(listCategories()).resolves.toEqual([])

    expect(headersOf().Authorization).toBeUndefined()
  })

  it('consulta o uso com GET /categories/:id/usage', async () => {
    stub(200, { version: 'v1', data: { usageCount: 5 } })

    await expect(getCategoryUsage(ID)).resolves.toBe(5)

    expect(urlOf()).toMatch(new RegExp(`/categories/${ID}/usage$`))
    expect(initOf().method).toBe('GET')
  })

  it('cria com POST /categories e envia a request v1 normalizada', async () => {
    stub(201, { version: 'v1', data: category })

    await expect(
      createCategory({ name: '  Alimentação  ', type: 'expense', color: '#ff0000' }),
    ).resolves.toEqual(category)

    expect(urlOf()).toMatch(/\/categories$/)
    expect(initOf().method).toBe('POST')
    expect(headersOf()['Content-Type']).toBe('application/json')
    expect(JSON.parse(String(initOf().body))).toEqual({
      name: 'Alimentação',
      type: 'expense',
      color: '#ff0000',
    })
  })

  it('atualiza com PATCH /categories/:id', async () => {
    stub(200, { version: 'v1', data: { ...category, name: 'Mercado' } })

    await expect(updateCategory(ID, { name: 'Mercado' })).resolves.toMatchObject({
      name: 'Mercado',
    })

    expect(urlOf()).toMatch(new RegExp(`/categories/${ID}$`))
    expect(initOf().method).toBe('PATCH')
    expect(JSON.parse(String(initOf().body))).toEqual({ name: 'Mercado' })
  })

  it('exclui com DELETE /categories/:id sem ler corpo (204)', async () => {
    // Prova real de não-leitura: se o cliente chamar `json()` em 204, o teste falha.
    const json = vi.fn(async () => {
      throw new Error('json() não deveria ser chamado em 204')
    })
    fetchMock.mockResolvedValueOnce({ status: 204, ok: true, json })

    await expect(deleteCategory(ID)).resolves.toBeUndefined()

    expect(json).not.toHaveBeenCalled()
    expect(urlOf()).toMatch(new RegExp(`/categories/${ID}$`))
    expect(initOf().method).toBe('DELETE')
    expect(initOf().body).toBeUndefined()
    expect(headersOf()['Content-Type']).toBeUndefined()
  })

  it('rejeita resposta fora do contrato v1 (strictObject)', async () => {
    stub(200, {
      version: 'v1',
      data: [{ ...category, user_id: 'nunca-no-payload' }],
    })

    await expect(listCategories()).rejects.toThrow()
  })
})

describe('categories.http — mapeamento de falhas do contrato', () => {
  it('401 do wrapper falha com login-required (retry/limpeza no wrapper)', async () => {
    stub(401)

    await expect(listCategories()).rejects.toThrow('login-required')
    expect(sessionMocks.fetchWithAuth).toHaveBeenCalledTimes(1)
  })

  it('propaga o sucesso após retry do wrapper (401→refresh→200)', async () => {
    // O wrapper já resolveu o 401 com 1 refresh; o service só vê o 200 final.
    sessionMocks.fetchWithAuth.mockResolvedValueOnce({
      status: 200,
      ok: true,
      json: async () => ({ version: 'v1', data: [category] }),
    })

    await expect(listCategories()).resolves.toEqual([category])
    expect(sessionMocks.fetchWithAuth).toHaveBeenCalledTimes(1)
  })

  it('404 vira category-not-found', async () => {
    stub(404, { message: 'category-not-found', error: 'Not Found', statusCode: 404 })

    await expect(updateCategory(ID, { name: 'X' })).rejects.toThrow('category-not-found')
  })

  it('409 vira CategoryInUseError tipado com usageCount', async () => {
    stub(409, { version: 'v1', error: 'category-in-use', usageCount: 3 })

    const error = await deleteCategory(ID).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(CategoryInUseError)
    expect((error as CategoryInUseError).usageCount).toBe(3)
    expect((error as Error).message).toBe('category-in-use')
  })

  it('400 vira CategoryFieldError nomeando o campo', async () => {
    stub(400, { version: 'v1', field: 'name', message: 'obrigatório' })

    const error = await createCategory({ name: 'X', type: 'expense' }).catch(
      (e: unknown) => e,
    )

    expect(error).toBeInstanceOf(CategoryFieldError)
    expect((error as CategoryFieldError).field).toBe('name')
    expect((error as Error).message).toContain('name')
  })

  it('503 com message usage-source-missing vira UsageSourceMissingError(missing)', async () => {
    stub(503, { statusCode: 503, message: 'usage-source-missing' })

    const error = await getCategoryUsage(ID).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(UsageSourceMissingError)
    expect((error as UsageSourceMissingError).reason).toBe('usage-source-missing')
    expect((error as Error).message).toBe('usage-source-missing')
  })

  it('503 sem a marca do contrato vira UsageSourceMissingError(unavailable)', async () => {
    stub(503, { statusCode: 503, message: 'Service Unavailable' })

    const error = await listCategories().catch((e: unknown) => e)

    expect(error).toBeInstanceOf(UsageSourceMissingError)
    expect((error as UsageSourceMissingError).reason).toBe('usage-source-unavailable')
    expect((error as Error).message).toBe('usage-source-unavailable')
  })

  it('status inesperado falha com categories-failed:<status>', async () => {
    stub(500)

    await expect(listCategories()).rejects.toThrow('categories-failed:500')
  })
})

describe('categories.http — mappers para fiação futura', () => {
  it('categoryResponseToRowProjection renomeia color para color_hex', () => {
    expect(categoryResponseToRowProjection(category)).toEqual({
      id: ID,
      name: 'Alimentação',
      type: 'expense',
      color_hex: '#ff0000',
    })
  })

  it('categoryResponseToView entrega o contrato de UI com usageCount', () => {
    expect(categoryResponseToView(category)).toEqual({
      id: ID,
      name: 'Alimentação',
      type: 'expense',
      color: '#ff0000',
      isSystem: false,
      usageCount: 2,
    })
  })
})
