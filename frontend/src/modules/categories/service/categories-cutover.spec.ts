import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// RF-04 — guarda de CUTOVER (substituta de categories-shadow.spec.ts).
// Prova a fiação e nomeia a substituta. Falha alto se a fiação regredir.

const legacy = ['supa', 'base'].join('')
const categoryQuery = ['from', "('categories')"].join('')
const legacyCall = `${legacy}.${categoryQuery}`
const legacyAuth = `${legacy}.auth`
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../..')
const FILE = 'frontend/src/modules/categories/service/categories.service.ts'

function source(relativePath: string): string {
  return readFileSync(resolve(ROOT, relativePath), 'utf8')
}

function sourcesIn(relativeDir: string): string[] {
  const dir = resolve(ROOT, relativeDir)
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && ['.ts', '.tsx'].includes(extname(e.name)) && !e.name.includes('.spec.'))
    .map((e) => readFileSync(join(dir, e.name), 'utf8'))
}

describe('RF-04 — guarda de cutover de categories', () => {
  it('nomeia a substituta e mantém o legado no disco (rollback aditivo)', () => {
    expect(readFileSync(fileURLToPath(import.meta.url), 'utf8')).toContain(
      'categories-shadow.spec.ts',
    )
    expect(existsSync(resolve(ROOT, FILE))).toBe(true)
    expect(existsSync(resolve(ROOT, 'frontend/src/modules/categories/service/categories.http.ts'))).toBe(true)
  })

  it('store e tela importam a fachada, nunca o client HTTP', () => {
    for (const path of [
      'frontend/src/modules/categories/store/categories.store.ts',
      'frontend/src/modules/categories/pages/CategoriesScreen.tsx',
    ]) {
      const text = source(path)
      expect(text).toContain('../service/categories.service')
      expect(text).not.toContain('categories.http')
    }
  })

  it('fachada delega ao cliente HTTP v1', () => {
    expect(source(FILE)).toContain("from './categories.http'")
  })

  it('0 leitura herdada de categories e 0 sessão herdada nos paths migrados', () => {
    const texts = [
      source(FILE),
      ...sourcesIn('frontend/src/modules/categories/store'),
      ...sourcesIn('frontend/src/modules/categories/pages'),
    ]
    for (const text of texts) {
      expect(text.toLowerCase().includes(legacyCall)).toBe(false)
      expect(text.toLowerCase().includes(legacyAuth)).toBe(false)
    }
  })

  it('a guarda proibindo fiação saiu no mesmo PR em que esta existe', () => {
    expect(existsSync(resolve(ROOT, 'frontend/src/modules/categories/service/categories-shadow.spec.ts'))).toBe(false)
  })
})
