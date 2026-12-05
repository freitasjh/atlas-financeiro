// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi, beforeEach } from 'vitest'
import { cleanup, renderHook, waitFor } from '@testing-library/react'

// RF-03 — nomes vêm da fachada HTTP; nenhum acoplamento herdado no hook.

const svc = vi.hoisted(() => ({ listCategories: vi.fn() }))
vi.mock('@/modules/categories/service/categories.service', () => svc)

import { useCategoryNames } from '../useCategoryNames'

const legacy = ['supa', 'base'].join('')

beforeEach(() => svc.listCategories.mockReset())
afterEach(cleanup)

describe('RF-03 — useCategoryNames pela fachada', () => {
  it('projeta id/nome e marca loaded', async () => {
    svc.listCategories.mockResolvedValue([
      { id: 'c1', name: 'Mercado' },
      { id: 'c2', name: 'Alimentação' },
    ])
    const { result } = renderHook(() => useCategoryNames())
    await waitFor(() => expect(result.current.loaded).toBe(true))
    expect([...result.current.categoryNames.entries()]).toEqual([
      ['c1', 'Mercado'],
      ['c2', 'Alimentação'],
    ])
  })

  it('erro mantém mapa vazio e loaded', async () => {
    // Resposta inválida da fachada também cai no fallback vazio.
    svc.listCategories.mockResolvedValue(null as never)
    const { result } = renderHook(() => useCategoryNames())
    await waitFor(() => expect(result.current.loaded).toBe(true))
    expect(result.current.categoryNames.size).toBe(0)
  })

  it('o código do hook não contém o cliente herdado', () => {
    const source = readFileSync(
      resolve(process.cwd(), 'frontend/src/modules/accounts/hooks/useCategoryNames.ts'),
      'utf8',
    ).toLowerCase()
    expect(source.includes(`${legacy}.from`)).toBe(false)
    expect(source.includes(`${legacy}.auth`)).toBe(false)
  })
})
