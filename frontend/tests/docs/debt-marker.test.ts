// DEBT-SUPABASE — gate de dívida localizada (ADR-002)
import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import {
  DEBT_DOC,
  DEBT_MANIFEST_PATH,
  DEBT_MARKER,
  debtHits,
  debtManifest,
  DEBT_DECLARED_OUTSIDE_INVENTORY,
  DEBT_MIGRATED_FROM_INVENTORY,
  frontendPath,
  secretPatternHits,
  type FrontendFile,
} from '../helpers/scan'

const doc = () => readFileSync(frontendPath(DEBT_DOC), 'utf8')

describe('BIGBANG-06 — dívida Supabase localizada, não isolamento', () => {
  it('doc tem marcador, dono e data de revisão', () => {
    const text = doc()
    expect(text).toContain(DEBT_MARKER)
    expect(text).toMatch(/dono:\s*\S+/i)
    expect(text).toMatch(/data de revisão:\s*\d{4}-\d{2}-\d{2}/i)
  })

  it('doc diz a verdade: alvo de dados, sem prova de desacoplamento', () => {
    const text = doc()
    expect(text).toContain('Supabase é alvo de dados; não há prova de desacoplamento')
    expect(text.toLowerCase()).toContain('contradição')
    for (const phrase of ['isolamento verificado', 'frontend desacoplado']) {
      expect(text.toLowerCase().includes(phrase)).toBe(false)
    }
  })

  it('manifesto é real e auditável: 43 entradas com token (não tautologia)', () => {
    const manifest = debtManifest()
    expect(existsSync(frontendPath(DEBT_MANIFEST_PATH))).toBe(true)
    expect(manifest.files.length).toBe(43)
    for (const pinned of [
      'src/components/auth/__tests__/signup-form.spec.tsx',
      'src/modules/accounts/service/accounts.service.ts',
      'src/components/layout/Navbar.tsx',
      'src/types/supabase.ts',
      DEBT_DOC,
    ]) {
      expect(manifest.files, `${pinned} ausente do inventário`).toContain(pinned)
    }
    const token = 'supa' + 'base'
    for (const rel of manifest.files) {
      const abs = frontendPath(rel)
      expect(existsSync(abs), `${rel} inexistente`).toBe(true)
      if (DEBT_MIGRATED_FROM_INVENTORY.includes(rel)) {
        expect(readFileSync(abs, 'utf8').toLowerCase().includes(token), `${rel} ainda acoplado`).toBe(
          false,
        )
        continue
      }
      expect(readFileSync(abs, 'utf8').toLowerCase().includes(token), `${rel} sem acoplamento`).toBe(true)
    }
    for (const rel of DEBT_DECLARED_OUTSIDE_INVENTORY) {
      const abs = frontendPath(rel)
      expect(existsSync(abs), `${rel} inexistente`).toBe(true)
      // useOfxLegacyRules migrou para `GET /rules` nesta fatia (RF-07): segue
      // pinado no helper até Q-07 decidir o manifesto, mas já não tem acoplamento.
      if (rel === 'src/modules/accounts/hooks/useOfxLegacyRules.ts') {
        expect(readFileSync(abs, 'utf8').toLowerCase().includes(token), `${rel} ainda acoplado`).toBe(
          false,
        )
        continue
      }
      expect(readFileSync(abs, 'utf8').toLowerCase().includes(token), `${rel} sem acoplamento`).toBe(true)
    }
    expect(doc()).toContain(DEBT_MANIFEST_PATH)
    expect(doc().includes('confinado a frontend/src/**')).toBe(false)
  })

  it('httpMigratedToNest: 34 paths existem, sem token e fora do manifesto', () => {
    const raw = JSON.parse(readFileSync(frontendPath(DEBT_MANIFEST_PATH), 'utf8')) as {
      files: string[]
      httpMigratedToNest?: { path: string; motivo: string }[]
    }
    const migrated = raw.httpMigratedToNest ?? []
    expect(migrated.map((e) => e.path)).toEqual([
      'src/modules/accounts/service/__tests__/accounts-create.spec.ts',
      'src/modules/accounts/service/__tests__/accounts-update.spec.ts',
      'src/modules/accounts/service/__tests__/delete-account.spec.ts',
      'src/modules/categories/service/categories.service.ts',
      'src/modules/categories/pages/CategoriesScreen.tsx',
      'src/modules/accounts/hooks/useCategoryNames.ts',
      'src/modules/accounts/hooks/useOfxLookups.ts',
      'src/modules/credit-cards/pages/CardsScreen.tsx',
      'src/modules/credit-cards/service/credit-cards.service.ts',
      'src/modules/credit-cards/service/__tests__/card-purchase.spec.ts',
      'src/modules/credit-cards/service/__tests__/credit-cards-guards.spec.ts',
      'src/modules/credit-cards/service/__tests__/credit-cards.service.spec.ts',
      'src/modules/credit-cards/service/__tests__/set-default-card.spec.ts',
      'src/modules/accounts/service/ofx-import.service.ts',
      'src/modules/accounts/service/__tests__/ofx-import.service.spec.ts',
      'src/modules/budgets/service/budgets.service.ts',
      'src/modules/budgets/pages/BudgetsScreen.tsx',
      'src/modules/budgets/service/__tests__/budgets.service.spec.ts',
      'src/boot/__tests__/auth-hash-bootstrap.spec.ts',
      'src/boot/auth-hash-bootstrap.ts',
      'src/components/auth/SignupForm.tsx',
      'src/components/shadcn/auth/forgot-password-form.test.tsx',
      'src/components/shadcn/auth/forgot-password-form.tsx',
      'src/lib/auth-hash-intent.ts',
      'src/lib/pending-password-setup.ts',
      'src/pages/SetPasswordPage.tsx',
      'src/pages/__tests__/public-signup.spec.tsx',
      'src/pages/__tests__/set-password-page-reload-fallback.spec.tsx',
      'src/internal/data/internal-reads.http.ts',
      'src/internal/data/internal-writes.http.ts',
      'src/internal/data/internal-client.ts',
      'src/internal/data/mfa-recovery-codes.service.ts',
      'src/internal/data/mfa-recovery-codes.service.spec.ts',
      'src/internal/data/__tests__/mfa-recovery-client.spec.ts',
    ])
    const token = 'supa' + 'base'
    for (const entry of migrated) {
      expect(entry.motivo, `${entry.path} sem motivo`).toBeTruthy()
      expect(raw.files, `${entry.path} reintroduzido como dívida falsa`).not.toContain(entry.path)
      const abs = frontendPath(entry.path)
      expect(existsSync(abs), `${entry.path} inexistente`).toBe(true)
      expect(readFileSync(abs, 'utf8').toLowerCase().includes(token), `${entry.path} ainda acoplado`).toBe(
        false,
      )
    }
  })

  it('debtHits acusa leak plantado fora do manifesto e não acusa arquivo pinado', () => {
    const token = 'supa' + 'base'
    const inside: FrontendFile[] = [
      { abs: '/x/a.ts', rel: 'src/components/layout/Navbar.tsx', text: `from '${token}'` },
    ]
    const outside: FrontendFile[] = [
      { abs: '/x/b.ts', rel: 'src/modules/acme/leak.ts', text: `import { ${token} } from 'x'` },
    ]
    expect(debtHits(inside)).toEqual([])
    expect(debtHits(outside).map((h) => h.file)).toEqual(['src/modules/acme/leak.ts'])
  })

  it('root real: 0 hit fora do manifesto e 0 padrão de credencial', () => {
    expect(debtHits()).toEqual([])
    expect(secretPatternHits()).toEqual([])
  })
})
