// @vitest-environment node
// RF-09/NFR-02 — guardas estáticas do cutover: 0 cliente herdado em service/
// (fachada + client), store, tela e hooks; modelos puros intactos por SPEC §10.
// Erros nomeados não ecoam PII.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  CategoryTenantMismatchError,
  InvoiceTenantMismatchError,
  PurchaseInvoicePaidError,
  mapInvoiceGuardError,
} from '../credit-cards.service'

const ROOT = join(__dirname, '..', '..')
const TARGETS = [
  'service/credit-cards.service.ts',
  'service/cards.http.ts',
  'store/credit-cards.store.ts',
  'pages/CardsScreen.tsx',
  'hooks/useCreditCards.ts',
  'hooks/useCardsView.ts',
]
const token = 'supa' + 'base'

describe('cards cutover — nenhum cliente herdado', () => {
  it('service/store/tela/hooks não contêm o token; modelos puros ficam por SPEC §10', () => {
    for (const rel of TARGETS) {
      const source = readFileSync(join(ROOT, rel), 'utf8').toLowerCase()
      expect(source.includes(token), `${rel} ainda acoplado`).toBe(false)
    }
  })

  it('cliente usa fetchWithAuth e não monta Authorization na mão', () => {
    const source = readFileSync(join(ROOT, 'service/cards.http.ts'), 'utf8')
    expect(source).toContain('fetchWithAuth')
    expect(source).not.toMatch(/Authorization:\s*Bearer/)
  })

  it('payloads de escrita não trazem campos proibidos no cliente', () => {
    const source = readFileSync(join(ROOT, 'service/cards.http.ts'), 'utf8')
    const bodies = [...source.matchAll(/body:\s*(\w+Request)\.parse/g)].map((m) => m[1])
    expect(bodies).toEqual([
      'createCreditCardRequest',
      'updateCreditCardRequest',
      'setDefaultCardRequest',
      'createInvoiceRequest',
      'payInvoiceRequest',
      'installmentsRequest',
    ])
    expect(source).toContain('body: parsed')
  })

  it('erros de guard preservam nomes sem id de terceiro', () => {
    expect(mapInvoiceGuardError(new Error('invoice-paid-locked'), 'inv-1')).toBeInstanceOf(
      PurchaseInvoicePaidError,
    )
    expect(mapInvoiceGuardError(new Error('invoice-tenant-mismatch'), 'inv-1')).toBeInstanceOf(
      InvoiceTenantMismatchError,
    )
    expect(mapInvoiceGuardError(new Error('category-tenant-mismatch'), 'inv-1')).toBeInstanceOf(
      CategoryTenantMismatchError,
    )
    const mapped = mapInvoiceGuardError(new Error('invoice-paid-locked'), 'inv-1')
    expect(mapped.message).toBe('invoice-already-paid')
    expect(JSON.stringify(mapped)).not.toMatch(/token|sub|pan|cpf/)
  })
})
