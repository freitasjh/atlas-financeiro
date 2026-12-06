// @vitest-environment happy-dom
// RF-08/RF-09 — tela fiada: saldo recarregado após confirmação e contadores
// do relatório (inclusive duplicados) visíveis sem corpo cru.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { I18nextProvider } from 'react-i18next'
import i18n from '@/i18n'
import { ImportOfxPage } from '../ImportOfxPage'
import { BB_FIXTURE } from '@/lib/ofx/__tests__/fixtures'

const accountRowsMock = vi.hoisted(() => ({ rows: [] as unknown[] }))
const listAccountsMock = vi.hoisted(() => vi.fn(async () => accountRowsMock.rows))
const ofxServiceMock = vi.hoisted(() => ({
  fetchExistingHashes: vi.fn(async () => new Set<string>()),
  confirmOfxImport: vi.fn(),
}))
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }))

vi.mock('@/modules/accounts/service/accounts.service', () => ({
  listAccounts: listAccountsMock,
  createAccount: vi.fn(),
  updateAccount: vi.fn(),
  deleteAccount: vi.fn(),
  recalcAccount: vi.fn(),
}))
vi.mock('@/modules/accounts/service/ofx-import.service', () => ofxServiceMock)
vi.mock('sonner', () => ({ toast: toastMock }))
vi.mock('@/modules/accounts/hooks/useOfxLegacyRules', () => ({
  loadLegacyRules: vi.fn(async () => []),
}))
vi.mock('@/modules/categories/service/categories.service', () => ({
  listCategories: vi.fn(async () => []),
}))

function accountRow(id: string) {
  return {
    id,
    user_id: 'u1',
    name: 'Conta Um',
    type: 'checking',
    initial_balance_cents: 100000,
    current_balance_cents: 100000,
    color: null,
    institution: 'itau',
    agency: '0001',
    account_number: '12345',
    account_digit: '0',
    is_default: false,
    connection_status: 'manual',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  } as never
}

function renderPage() {
  return render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter initialEntries={['/contas/importar?conta=acc-1']}>
        <ImportOfxPage />
      </MemoryRouter>
    </I18nextProvider>,
  )
}

async function confirm() {
  await screen.findByLabelText(i18n.t('accounts.targetAccount'))
  const input = document.querySelector('input[type="file"]') as HTMLInputElement
  fireEvent.change(input, { target: { files: [new File([BB_FIXTURE], 'bb.ofx', { type: 'application/x-ofx' })] } })
  fireEvent.click(
    await screen.findByRole('button', { name: i18n.t('accounts.staging.confirm', { count: 3 }) }),
  )
}

beforeEach(() => {
  accountRowsMock.rows = [accountRow('acc-1')]
  listAccountsMock.mockClear()
  ofxServiceMock.fetchExistingHashes.mockReset()
  ofxServiceMock.fetchExistingHashes.mockResolvedValue(new Set<string>())
  ofxServiceMock.confirmOfxImport.mockReset()
  toastMock.success.mockClear()
})

describe('cutover OFX — efeito visível na tela', () => {
  it('recarrega contas (saldo) depois de confirmar e mostra duplicados do relatório', async () => {
    ofxServiceMock.confirmOfxImport.mockResolvedValue({
      inserted: 2,
      duplicates: 1,
      failed: 0,
      aborted: 0,
      errors: [],
    })
    renderPage()
    await confirm()
    expect(await screen.findByText(i18n.t('accounts.ofx.successTitle'))).toBeTruthy()
    expect(
      screen.getByText(i18n.t('accounts.ofx.importDone', { inserted: 2, duplicates: 1 })),
    ).toBeTruthy()
    await waitFor(() => expect(listAccountsMock).toHaveBeenCalledTimes(2))
  })
})
