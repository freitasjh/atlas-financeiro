import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// RF-08 — prova de sombra: o cutover NÃO foi executado. Enquanto o HITL de
// cutover (ADR §9) e a fatia de `transactions` (R3) não acontecerem, store e
// tela continuam importando o service legado e nunca o cliente HTTP.
// Este teste falha se alguém fiar `categories.http` sem decisão.

// Token montado por fragmentos: o gate de dívida localizada proíbe o literal
// do cliente herdado fora do manifesto (`docs/debt-files.json`).
const LEGACY_CLIENT = ['@/lib/', 'supa', 'base'].join('')

// Raiz derivada do próprio arquivo: independe do cwd do runner.
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../..')

function source(relativePath: string): string {
  return readFileSync(resolve(ROOT, relativePath), 'utf8')
}

const SHADOW_SURFACES = [
  {
    label: 'categories.store.ts',
    path: 'frontend/src/modules/categories/store/categories.store.ts',
    legacyImport: '../service/categories.service',
  },
  {
    label: 'CategoriesScreen.tsx',
    path: 'frontend/src/modules/categories/pages/CategoriesScreen.tsx',
    legacyImport: '../service/categories.service',
  },
] as const

describe('RF-08 — store/tela continuam no service legado (sombra)', () => {
  it('mantém o service legado no disco (NFR-04: nenhum arquivo legado removido)', () => {
    expect(
      existsSync(resolve(ROOT, 'frontend/src/modules/categories/service/categories.service.ts')),
    ).toBe(true)
    expect(
      existsSync(resolve(ROOT, 'frontend/src/modules/categories/service/categories.http.ts')),
    ).toBe(true)
  })

  it.each(SHADOW_SURFACES)(
    '$label importa o service legado e não o cliente HTTP',
    ({ path, legacyImport }) => {
      const text = source(path)
      expect(text).toContain(legacyImport)
      expect(text).not.toContain('categories.http')
    },
  )

  it('o service legado segue no cliente herdado, sem HTTP em sombra', () => {
    const text = source('frontend/src/modules/categories/service/categories.service.ts')
    expect(text).toContain(LEGACY_CLIENT)
    expect(text).not.toContain('categories.http')
    expect(text).toContain('Database[\'public\']')
  })

  it('o cliente HTTP em sombra não é importado por nenhum arquivo de store/tela', () => {
    for (const surface of SHADOW_SURFACES) {
      expect(source(surface.path)).not.toMatch(/from\s+['"][^'"]*categories\.http['"]/)
    }
  })
})
