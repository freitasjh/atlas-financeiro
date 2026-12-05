// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { I18nextProvider } from 'react-i18next'
import { MemoryRouter } from 'react-router-dom'
import i18n from '@/i18n'
import { useCategoriesStore } from '../../store/categories.store'
import { CategoriesScreen } from '../CategoriesScreen'
import type { CategoryRow } from '../../service/categories.service'

const svc = vi.hoisted(() => {
  class CategoryInUseError extends Error {
    readonly usageCount: number
    constructor(count: number) {
      super('category-in-use')
      this.name = 'CategoryInUseError'
      this.usageCount = count
    }
  }
  class UsageSourceMissingError extends Error {
    readonly reason: string
    constructor(reason: string) {
      super(reason)
      this.name = 'UsageSourceMissingError'
      this.reason = reason
    }
  }
  return {
    listCategories: vi.fn(),
    createCategory: vi.fn(),
    updateCategory: vi.fn(),
    deleteCategory: vi.fn(),
    countCategoryUsage: vi.fn(),
    countCategoriesUsage: vi.fn(),
    CategoryInUseError,
    UsageSourceMissingError,
  }
})
vi.mock('../../service/categories.service', () => svc)

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const row = (): CategoryRow =>
  ({
    id: 'c1',
    user_id: '',
    parent_id: null,
    name: 'Mercado',
    type: 'expense',
    icon_code: null,
    color_hex: null,
    spending_limit_cents: 0,
    created_at: '',
  }) as CategoryRow

function renderScreen() {
  return render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter>
        <CategoriesScreen />
      </MemoryRouter>
    </I18nextProvider>,
  )
}

beforeEach(() => {
  useCategoriesStore.setState({ categories: [], status: 'idle', error: null })
  svc.listCategories.mockReset().mockResolvedValue([row()])
  svc.countCategoriesUsage.mockReset().mockResolvedValue(new Map([['c1', 4]]))
  svc.countCategoryUsage.mockReset().mockResolvedValue(4)
  svc.deleteCategory.mockReset().mockResolvedValue(undefined)
})

afterEach(async () => {
  cleanup()
  await i18n.changeLanguage('pt-BR')
})

describe('NFR-02 — lista vazia é empty state, não erro', () => {
  it('tabela sem linhas fica ready e sem loadError', async () => {
    svc.listCategories.mockResolvedValue([])
    renderScreen()
    expect(await screen.findByText(i18n.t('categories.emptyTitle'))).toBeTruthy()
    expect(useCategoriesStore.getState().status).toBe('ready')
    expect(useCategoriesStore.getState().error).toBeNull()
    expect(svc.countCategoriesUsage).not.toHaveBeenCalled()
  })
})

describe('RF-05/RF-06 — 503 nunca vira contagem 0 nem habilita exclusão', () => {
  it('uso indisponível não renderiza 0 na linha e mantém exclusão bloqueada', async () => {
    svc.countCategoriesUsage.mockRejectedValue(new svc.UsageSourceMissingError('usage-source-missing'))
    renderScreen()
    await screen.findByRole('table')
    await vi.waitFor(() => expect(svc.countCategoriesUsage).toHaveBeenCalled())
    const line = screen.getAllByRole('row').find((r) => r.textContent?.includes('Mercado'))
    expect(line?.textContent ?? '').not.toMatch(/\b0\b/)

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: i18n.t('categories.actionsOpen', { name: 'Mercado' }) }))
    const removes = await screen.findAllByText(i18n.t('categories.remove'))
    expect(removes[0]?.closest('[aria-disabled="true"]')).toBeTruthy()
  })
})

describe('RF-05 — 409 abre BlockedDialog com contagem honesta', () => {
  it('revalidação com uso abre o bloqueio com o número real', async () => {
    renderScreen()
    expect(await screen.findByText('Mercado')).toBeTruthy()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: i18n.t('categories.actionsOpen', { name: 'Mercado' }) }))
    await user.click(await screen.findByText(i18n.t('categories.remove')))
    expect(await screen.findByText(i18n.t('categories.blockedTitle'))).toBeTruthy()
    expect(screen.getByText(i18n.t('categories.blockedCount', { count: 4 }))).toBeTruthy()
  })
})
