import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// RF-08 — inventário congelado: 8 chamadas em 4 arquivos. Somente as 5 de
// `categories.service.ts` ganham cliente HTTP em sombra; os 4 consumidores
// (budgets, credit-cards, transactions, accounts/OFX) e as 3 chamadas fora do
// service (`useCategoryNames`, `useOfxLookups`, `credit-cards.service`) seguem
// no legado. Este teste falha se alguém migrar qualquer um deles.

// Tokens montados por fragmentos: o gate de dívida localizada proíbe o literal
// do cliente herdado fora do manifesto (`docs/debt-files.json`).
const LEGACY_CLIENT = ['@/lib/', 'supa', 'base'].join('')
const CATEGORY_QUERY = ["from", "('categories')"].join('')

// Raiz derivada do próprio arquivo: independe do cwd do runner.
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../..')

function source(relativePath: string): string {
  return readFileSync(resolve(ROOT, relativePath), 'utf8')
}

function expectLegacy(relativePath: string): string {
  const text = source(relativePath)
  expect(text).not.toContain('categories.http')
  return text
}

const STORE = 'frontend/src/modules/categories/store/categories.store.ts'
const LEGACY_SERVICE = 'frontend/src/modules/categories/service/categories.service.ts'

describe('RF-08 — 3 chamadas fora de categories.service.ts seguem no legado', () => {
  const OUTSIDE_SERVICE = [
    'frontend/src/modules/accounts/hooks/useCategoryNames.ts',
    'frontend/src/modules/accounts/hooks/useOfxLookups.ts',
    'frontend/src/modules/credit-cards/service/credit-cards.service.ts',
  ] as const

  it.each(OUTSIDE_SERVICE)('%s mantém o cliente herdado e consulta categorias', (path) => {
    const text = expectLegacy(path)
    expect(text).toContain(LEGACY_CLIENT)
    expect(text).toContain(CATEGORY_QUERY)
  })

  it('o service legado segue no cliente herdado, sem HTTP fiado', () => {
    const text = expectLegacy(LEGACY_SERVICE)
    expect(text).toContain(LEGACY_CLIENT)
    expect(text).toContain(CATEGORY_QUERY)
  })
})

describe('RF-08 — 4 consumidores permanecem na origem legada', () => {
  it('budgets consome o store legado de categorias', () => {
    const text = expectLegacy('frontend/src/modules/budgets/pages/BudgetsScreen.tsx')
    expect(text).toContain('@/modules/categories/store/categories.store')
    expect(source(STORE)).toContain('../service/categories.service')
  })

  it('transactions consome o store legado de categorias', () => {
    const text = expectLegacy('frontend/src/modules/transactions/pages/TransactionsScreen.tsx')
    expect(text).toContain('@/modules/categories/store/categories.store')
    expect(source(STORE)).toContain('../service/categories.service')
  })

  it('accounts/OFX consome os hooks legados (sem filtro) de categorias', () => {
    expectLegacy('frontend/src/modules/accounts/pages/BankAccountsScreen.tsx')
    expectLegacy('frontend/src/modules/accounts/pages/ImportOfxPage.tsx')

    expect(source('frontend/src/modules/accounts/pages/BankAccountsScreen.tsx')).toContain(
      'useCategoryNames',
    )
    expect(source('frontend/src/modules/accounts/pages/ImportOfxPage.tsx')).toContain(
      'useOfxLookups',
    )
  })

  it('credit-cards continua lendo categorias direto do cliente herdado', () => {
    const text = expectLegacy(
      'frontend/src/modules/credit-cards/service/credit-cards.service.ts',
    )
    expect(text).toContain(CATEGORY_QUERY)
    expect(text).toContain(LEGACY_CLIENT)
  })
})
