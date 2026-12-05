// @vitest-environment happy-dom
// DEBT-SUPABASE (inventário) — useOfxLookups: categorias via fachada HTTP e
// `rules` via helper legado; fallback vazio honesto em erro/fechado.
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'

const svc = vi.hoisted(() => ({
  listCategories: vi.fn(),
  loadLegacyRules: vi.fn(),
}))
vi.mock('@/modules/categories/service/categories.service', () => ({
  listCategories: svc.listCategories,
}))
vi.mock('../useOfxLegacyRules', () => ({ loadLegacyRules: svc.loadLegacyRules }))

import { useOfxLookups } from '../useOfxLookups'

beforeEach(() => {
  svc.listCategories.mockReset()
  svc.loadLegacyRules.mockReset()
})

describe('whenLookupsLoad_thenCategoriesAndRules', () => {
  it('categorias vêm da fachada e rules do helper legado', async () => {
    svc.listCategories.mockResolvedValue([{ id: 'c1', name: 'Alimentação' }])
    svc.loadLegacyRules.mockResolvedValue([
      { keyword: 'ifood', category_id: 'c1', priority: 0 },
    ])
    const { result } = renderHook(() => useOfxLookups(true))
    await waitFor(() => expect(result.current.loaded).toBe(true))
    expect(result.current.categories).toEqual([{ id: 'c1', name: 'Alimentação' }])
    expect(result.current.rules).toEqual([
      { keyword: 'ifood', category_id: 'c1', priority: 0 },
    ])
    expect(svc.listCategories).toHaveBeenCalledTimes(1)
    expect(svc.loadLegacyRules).toHaveBeenCalledTimes(1)
  })

  it('modal fechado não consulta nada', () => {
    renderHook(() => useOfxLookups(false))
    expect(svc.listCategories).not.toHaveBeenCalled()
    expect(svc.loadLegacyRules).not.toHaveBeenCalled()
  })

  it('erro honesto: fallback vazio sem quebrar', async () => {
    svc.listCategories.mockRejectedValue(new Error('login-required'))
    svc.loadLegacyRules.mockRejectedValue(new Error('unavailable'))
    const { result } = renderHook(() => useOfxLookups(true))
    await waitFor(() => expect(result.current.loaded).toBe(true))
    expect(result.current.categories).toEqual([])
    expect(result.current.rules).toEqual([])
  })
})
