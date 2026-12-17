import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// RF-04/RF-07 — guarda de contenção (substituta de categories-consumers.spec.ts).
// Budgets/transactions permanecem na origem atual; cards migrou para cards.http
// (substituta nomeada) e hooks/helper legado são verificados de fora do módulo.

const legacy = ['supa', 'base'].join('')
const categoryQuery = ['from', "('categories')"].join('')
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../..')

function source(relativePath: string): string {
  return readFileSync(resolve(ROOT, relativePath), 'utf8')
}

const CONSUMERS = [
  'frontend/src/modules/budgets/pages/BudgetsScreen.tsx',
  'frontend/src/modules/transactions/pages/TransactionsScreen.tsx',
  'frontend/src/modules/credit-cards/pages/CardsScreen.tsx',
] as const

describe('RF-08 — consumidores fora do escopo contidos', () => {
  it('nomeia a substituta da guarda de sombra', () => {
    expect(readFileSync(fileURLToPath(import.meta.url), 'utf8')).toContain(
      'categories-consumers.spec.ts',
    )
  })

  it('budgets/transactions/cards consomem o store inalterado', () => {
    for (const path of CONSUMERS) {
      expect(source(path)).toContain('@/modules/categories/store/categories.store')
    }
    expect(source('frontend/src/modules/categories/store/categories.store.ts')).toContain(
      '../service/categories.service',
    )
  })

  it('credit-cards trocou a guarda de consumidor pela substituta cards.http (v1)', () => {
    // cards-invoices-nest RF-09: a fachada delegou ao cliente HTTP v1; a
    // validação de categoria do dono agora vive na borda Nest (RF-06).
    const text = source('frontend/src/modules/credit-cards/service/credit-cards.service.ts')
      .toLowerCase()
      .replace(/\s+/g, '')
    expect(text.includes(legacy)).toBe(false)
    expect(text.includes(`${legacy}.${categoryQuery}`)).toBe(false)
    expect(source('frontend/src/modules/credit-cards/service/cards.http.ts')).toContain(
      'fetchWithAuth',
    )
  })

  it('dashboard segue sem import direto do store de categorias', () => {
    for (const path of [
      'frontend/src/app/dashboard',
      'frontend/src/lib/dashboard',
    ]) {
      if (!existsSync(resolve(ROOT, path))) continue
      for (const file of readdirSync(resolve(ROOT, path), { withFileTypes: true })) {
        if (!file.isFile() || !file.name.endsWith('.ts')) continue
        expect(source(`${path}/${file.name}`)).not.toContain('categories/store/categories.store')
      }
    }
  })
})

describe('RF-03 — hooks migrados e helper legado de rules', () => {
  it('os 2 hooks não contêm o cliente herdado', () => {
    for (const path of [
      'frontend/src/modules/accounts/hooks/useCategoryNames.ts',
      'frontend/src/modules/accounts/hooks/useOfxLookups.ts',
    ]) {
      const text = source(path).toLowerCase()
      expect(text.includes(`${legacy}.from`)).toBe(false)
      expect(text.includes(`${legacy}.auth`)).toBe(false)
      expect(source(path)).toContain('listCategories')
    }
  })

  it('rules vem do GET /rules via helper nomeado, sem leitura de categories', () => {
    const path = 'frontend/src/modules/accounts/hooks/useOfxLegacyRules.ts'
    expect(existsSync(resolve(ROOT, path))).toBe(true)
    const text = source(path).toLowerCase().replace(/\s+/g, '')
    expect(text.includes(legacy)).toBe(false)
    expect(text.includes(`${legacy}.${categoryQuery}`)).toBe(false)
    expect(source(path)).toContain('listRulesHttp')
    expect(source('frontend/src/modules/accounts/service/rules.http.ts')).toContain('fetchWithAuth')
    expect(source('frontend/src/modules/accounts/hooks/useOfxLookups.ts')).toContain('loadLegacyRules')
  })

  it('a guarda antiga saiu no mesmo PR em que esta existe', () => {
    expect(existsSync(resolve(ROOT, 'frontend/src/modules/categories/service/categories-consumers.spec.ts'))).toBe(false)
  })
})
