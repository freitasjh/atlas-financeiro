// budgets-nest RF-06 — trava de fronteira com foco em budgets.http: o módulo
// budgets compõe SÓ primitivos `@/components/shadcn/ui/*` (SPEC §7) e o núcleo
// nunca importa UI. Nenhuma janela sem guarda entre a antiga trava e esta.
import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const MODULE_ROOT = join(__dirname, '..')
const CORE_DIRS = ['model', 'service', 'store', 'hooks']
const UI_DIRS = ['components', 'pages']

function listFiles(dir: string): string[] {
  const entries = readdirSync(dir)
  const files: string[] = []
  for (const entry of entries) {
    if (entry === '__tests__') continue
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) files.push(...listFiles(full))
    else if (full.endsWith('.ts') || full.endsWith('.tsx')) files.push(full)
  }
  return files
}

function filesIn(dirs: string[]): string[] {
  return dirs.flatMap((dir) => listFiles(join(MODULE_ROOT, dir)))
}

describe('whenBudgetsHttpCompiles_thenShadcnBoundaryHolds', () => {
  it('núcleo nunca importa UI (shadcn, sonner, router, i18n-react)', () => {
    const offenders: string[] = []
    for (const file of filesIn(CORE_DIRS)) {
      const source = readFileSync(file, 'utf8')
      if (/@\/components\/shadcn|from 'sonner'|from 'react-router|from 'react-i18next/.test(source)) {
        offenders.push(file)
      }
    }
    expect(offenders).toEqual([])
  })

  it('components/pages compõem SÓ primitivos de @/components/shadcn/ui', () => {
    const offenders: string[] = []
    for (const file of filesIn(UI_DIRS)) {
      const source = readFileSync(file, 'utf8')
      const imports = [...source.matchAll(/from '(@\/components\/shadcn[^']*)'/g)].map((m) => m[1])
      for (const imp of imports) {
        if (!imp.startsWith('@/components/shadcn/ui/')) offenders.push(`${file} -> ${imp}`)
      }
    }
    expect(offenders).toEqual([])
  })

  it('budgets.http é a única borda: fetchWithAuth presente, 0 acoplamento herdado em service/client/store/pages/hooks', () => {
    const legacy = 'supa' + 'base'
    const client = readFileSync(join(MODULE_ROOT, 'service/budgets.http.ts'), 'utf8')
    expect(client).toContain("from '@/session/session'")
    expect(client).toContain('fetchWithAuth')
    const offenders: string[] = []
    for (const file of filesIn(['service', 'store', 'pages', 'hooks'])) {
      if (readFileSync(file, 'utf8').toLowerCase().includes(legacy)) offenders.push(file)
    }
    expect(offenders).toEqual([])
  })
})
