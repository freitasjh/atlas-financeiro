import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API_BASE, clearSession, setSession } from '@/session/session'
import { loadLegacyRules, toLegacyRules } from '../useOfxLegacyRules'

// RF-07 — regras de OFX vêm de `GET /rules` (Nest, dono no servidor) e são
// mapeadas para a forma do staging puro. Erro nunca inventa regra.

const fetchMock = vi.fn()

function jsonResponse(status: number, body: unknown): Response {
  return { status, ok: status >= 200 && status < 300, json: async () => body } as Response
}

beforeEach(() => {
  fetchMock.mockReset()
  setSession('access-token', null)
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  clearSession()
  vi.unstubAllGlobals()
})

describe('RF-07 — regras de OFX via GET /rules', () => {
  it('mapeia targetCategoryId -> category_id em ordem determinística', () => {
    expect(
      toLegacyRules([
        { keyword: 'uber', targetCategoryId: 'c2', priority: 1 },
        { keyword: 'ifood', targetCategoryId: 'c1', priority: 0 },
        { keyword: '99', targetCategoryId: 'c3', priority: 1 },
      ]),
    ).toEqual([
      { keyword: 'ifood', category_id: 'c1', priority: 0 },
      { keyword: '99', category_id: 'c3', priority: 1 },
      { keyword: 'uber', category_id: 'c2', priority: 1 },
    ])
  })

  it('chama o contrato v1 sem dono no request e devolve as regras', async () => {
    const catA = '11111111-1111-4111-8111-111111111111'
    const catB = '22222222-2222-4222-8222-222222222222'
    fetchMock.mockResolvedValue(
      jsonResponse(200, {
        version: 'v1',
        data: [
          { keyword: 'mercado', targetCategoryId: catA, priority: 0 },
          { keyword: 'uber', targetCategoryId: catB, priority: 2 },
        ],
      }),
    )

    await expect(loadLegacyRules()).resolves.toEqual([
      { keyword: 'mercado', category_id: catA, priority: 0 },
      { keyword: 'uber', category_id: catB, priority: 2 },
    ])
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe(`${API_BASE}/rules`)
    expect(init.method).toBe('GET')
    expect(init.body).toBeUndefined()
    expect(url).not.toMatch(/user_id|tenant|owner|sub=/)
  })

  it('erro HTTP (401/500) => fallback vazio honesto', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(401, { error: 'unauthorized' }))
    await expect(loadLegacyRules()).resolves.toEqual([])

    fetchMock.mockResolvedValueOnce(jsonResponse(500, { error: 'generic' }))
    await expect(loadLegacyRules()).resolves.toEqual([])
  })

  it('rejeição de rede => fallback vazio sem quebrar', async () => {
    fetchMock.mockRejectedValue(new Error('network down'))
    await expect(loadLegacyRules()).resolves.toEqual([])
  })

  it('payload fora do contrato => fallback vazio', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { version: 'v2', data: [{ keyword: '' }] }))
    await expect(loadLegacyRules()).resolves.toEqual([])
  })
})
