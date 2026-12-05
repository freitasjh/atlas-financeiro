import { readFileSync, readdirSync } from 'node:fs'
import { dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// NFR-03 — nenhuma afirmação positiva de isolamento em produção antes de E2.
// Prova local E1 é rotulada; o dono segue em Principal.sub no backend.

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../..')
const OWNER_KEY = ['user', '_id'].join('')

function sourcesIn(relativeDir: string): string[] {
  const dir = resolve(ROOT, relativeDir)
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && ['.ts', '.tsx'].includes(extname(e.name)) && !e.name.includes('.spec.'))
    .map((e) => readFileSync(join(dir, e.name), 'utf8'))
}

describe('NFR-03 — linguagem de isolamento', () => {
  it('nenhum artefato migrado afirma isolamento em produção', () => {
    const forbidden = [/'isolamento\s+(garantido|verificado|comprovado)/i, /isolamento\s+em\s+produção/i]
    const texts = [
      ...sourcesIn('frontend/src/modules/categories/service'),
      ...sourcesIn('frontend/src/modules/categories/store'),
      ...sourcesIn('frontend/src/modules/categories/pages'),
      ...sourcesIn('frontend/src/modules/accounts/hooks'),
    ]
    for (const text of texts) {
      for (const pattern of forbidden) {
        const line = text.split('\n').find((l) => pattern.test(l) && !/não|0 afirmação|antes de E2|sem/i.test(l))
        expect(line, `afirmação proibida: ${line ?? ''}`).toBeUndefined()
      }
    }
  })

  it('payload do cliente não aceita o campo de dono', () => {
    const http = readFileSync(resolve(ROOT, 'frontend/src/modules/categories/service/categories.http.ts'), 'utf8')
    expect(http.toLowerCase().includes(OWNER_KEY)).toBe(false)
  })
})
