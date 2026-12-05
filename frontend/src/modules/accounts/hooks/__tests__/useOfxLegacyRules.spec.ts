import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { toLegacyRules } from '../useOfxLegacyRules'

// RF-03 — helper legado declarado: `rules` fica no cliente antigo, fora dos
// 2 hooks migrados. Dívida nomeada no inventário, não isolamento.

const legacy = ['supa', 'base'].join('')
const rulesQuery = ['from', "('rules')"].join('')
const categoryQuery = ['from', "('categories')"].join('')

describe('RF-03 — helper legado de rules', () => {
  it('projeta keyword/categoria/prioridade sem tocar categorias', () => {
    expect(
      toLegacyRules([
        { keyword: 'ifood', target_category_id: 'c1', priority: 0 },
        { keyword: 'bad', target_category_id: null, priority: 2 },
      ]),
    ).toEqual([{ keyword: 'ifood', category_id: 'c1', priority: 0 }])
  })

  it('faz a leitura declarada de rules e nenhuma de categories', () => {
    const source = readFileSync(
      resolve(process.cwd(), 'frontend/src/modules/accounts/hooks/useOfxLegacyRules.ts'),
      'utf8',
    )
      .toLowerCase()
      .replace(/\s+/g, '')
    expect(source.includes(`${legacy}.${rulesQuery}`)).toBe(true)
    expect(source.includes(`${legacy}.${categoryQuery}`)).toBe(false)
  })
})
