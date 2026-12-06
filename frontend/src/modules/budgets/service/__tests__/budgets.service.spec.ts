// budgets-nest RF-06 — fachada estável sobre budgets.http: mesmas assinaturas,
// BudgetRow sentinela e Map de gasto derivado do envelope único (1 GET).
import { beforeEach, describe, expect, it, vi } from 'vitest'

const ID = '123e4567-e89b-12d3-a456-426614174000'
const MONTH = '2026-11-01'

const http = vi.hoisted(() => {
  class FakeBudgetAlreadyExistsError extends Error {
    constructor() {
      super('budget-already-exists')
      this.name = 'BudgetAlreadyExistsError'
    }
  }
  return {
    listBudgetsHttp: vi.fn(),
    createBudgetHttp: vi.fn(),
    updateBudgetHttp: vi.fn(),
    deleteBudgetHttp: vi.fn(),
    BudgetAlreadyExistsError: FakeBudgetAlreadyExistsError,
  }
})
vi.mock('../budgets.http', () => http)

function item(overrides: Record<string, unknown> = {}) {
  return {
    id: 'b1',
    categoryId: ID,
    month: MONTH,
    limitCents: 10000,
    spentCents: 8000,
    ...overrides,
  }
}

type Service = typeof import('../budgets.service')

async function freshService(): Promise<Service> {
  vi.resetModules()
  return import('../budgets.service')
}

beforeEach(() => {
  for (const fn of [
    http.listBudgetsHttp,
    http.createBudgetHttp,
    http.updateBudgetHttp,
    http.deleteBudgetHttp,
  ]) {
    fn.mockReset()
  }
})

describe('whenFacadeLists_thenBudgetRowShapeIsPreserved', () => {
  it('projeta o item v1 para BudgetRow com sentinela de dono', async () => {
    http.listBudgetsHttp.mockResolvedValue([item()])
    const svc = await freshService()
    const rows = await svc.listBudgets(MONTH)
    expect(rows).toEqual([
      {
        id: 'b1',
        user_id: '',
        tenant_id: null,
        category_id: ID,
        month: MONTH,
        limit_cents: 10000,
        created_at: '',
        updated_at: '',
      },
    ])
    expect(http.listBudgetsHttp).toHaveBeenCalledWith(MONTH)
  })

  it('recusa mês inválido sem chamar a rede', async () => {
    const svc = await freshService()
    await expect(svc.listBudgets('2026-11-15')).rejects.toThrow('invalid-month')
    expect(http.listBudgetsHttp).not.toHaveBeenCalled()
  })
})

describe('whenFacadeSpending_thenOneEnvelopeFeedsBothReads', () => {
  it('listBudgets + spendingByCategory em paralelo ⇒ 1 GET e Map de spentCents', async () => {
    http.listBudgetsHttp.mockResolvedValue([
      item({ id: 'b1', categoryId: ID, spentCents: 8000 }),
      item({ id: 'b2', categoryId: '123e4567-e89b-12d3-a456-426614174001', spentCents: 0 }),
    ])
    const svc = await freshService()
    const [rows, spending] = await Promise.all([
      svc.listBudgets(MONTH),
      svc.spendingByCategory(MONTH),
    ])
    expect(rows).toHaveLength(2)
    expect(http.listBudgetsHttp).toHaveBeenCalledTimes(1)
    expect(spending.get(ID)).toBe(8000)
    expect(spending.get('123e4567-e89b-12d3-a456-426614174001')).toBe(0)
  })

  it('spendingByCategory isolado deriva o Map do envelope, sem endpoint extra', async () => {
    http.listBudgetsHttp.mockResolvedValue([item({ spentCents: 8000 })])
    const svc = await freshService()
    const spending = await svc.spendingByCategory(MONTH)
    expect(http.listBudgetsHttp).toHaveBeenCalledWith(MONTH)
    expect([...spending.entries()]).toEqual([[ID, 8000]])
  })
})

describe('whenFacadeMutates_thenSignaturesAndNamedErrorSurvive', () => {
  it('create/update/delete delegam ao client com os mesmos argumentos', async () => {
    http.createBudgetHttp.mockResolvedValue(item())
    http.updateBudgetHttp.mockResolvedValue(item({ limitCents: 20000 }))
    http.deleteBudgetHttp.mockResolvedValue(undefined)
    const svc = await freshService()
    const input = { category_id: ID, month: MONTH, limit_cents: 10000 }
    expect((await svc.createBudget(input)).limit_cents).toBe(10000)
    expect(http.createBudgetHttp).toHaveBeenCalledWith({
      categoryId: ID,
      month: MONTH,
      limitCents: 10000,
    })
    expect((await svc.updateBudget('b1', { limit_cents: 20000 })).limit_cents).toBe(20000)
    expect(http.updateBudgetHttp).toHaveBeenCalledWith('b1', { limitCents: 20000 })
    await svc.deleteBudget('b1')
    expect(http.deleteBudgetHttp).toHaveBeenCalledWith('b1')
  })

  it('409 tipado do client chega como BudgetAlreadyExistsError da fachada', async () => {
    http.createBudgetHttp.mockRejectedValue(new http.BudgetAlreadyExistsError())
    const svc = await freshService()
    const error = await svc
      .createBudget({ category_id: ID, month: MONTH, limit_cents: 10000 })
      .catch((e: unknown) => e)
    expect(error).toBeInstanceOf(svc.BudgetAlreadyExistsError)
    expect((error as Error).message).toBe('budget-already-exists')
  })

  it('escrita válida invalida o cache: reload traz spentCents atualizado', async () => {
    http.listBudgetsHttp.mockResolvedValueOnce([item({ spentCents: 8000 })])
    const svc = await freshService()
    expect((await svc.spendingByCategory(MONTH)).get(ID)).toBe(8000)
    http.createBudgetHttp.mockResolvedValue(item())
    http.listBudgetsHttp.mockResolvedValueOnce([item({ spentCents: 15000 })])
    await svc.createBudget({ category_id: ID, month: MONTH, limit_cents: 10000 })
    expect((await svc.spendingByCategory(MONTH)).get(ID)).toBe(15000)
    expect(http.listBudgetsHttp).toHaveBeenCalledTimes(2)
  })
})

describe('whenOwnerChanges_thenNoSettledSnapshotSurvives', () => {
  it('dono A resolve o mês; novo token de B ⇒ 2º GET, 0 dado de A, 401 propagado', async () => {
    http.listBudgetsHttp.mockResolvedValueOnce([item({ id: 'a1', spentCents: 8000 })])
    const svc = await freshService()
    const aRows = await svc.listBudgets(MONTH)
    expect(aRows[0]?.id).toBe('a1')
    expect(http.listBudgetsHttp).toHaveBeenCalledTimes(1)

    // Mesma aba, novo dono: token diferente ⇒ novo request, sem cache de A.
    http.listBudgetsHttp.mockRejectedValueOnce(new Error('login-required'))
    const error = await svc.listBudgets(MONTH).catch((e: unknown) => e)
    expect((error as Error).message).toBe('login-required')
    expect(http.listBudgetsHttp).toHaveBeenCalledTimes(2)
  })

  it.each(['create', 'update', 'delete'] as const)(
    'GET em voo + %s ⇒ escrita invalida, carga posterior não devolve snapshot antigo',
    async (operation) => {
      let release!: (value: unknown[]) => void
      http.listBudgetsHttp.mockImplementationOnce(
        () => new Promise((resolve) => { release = resolve }),
      )
      const svc = await freshService()
      const inflight = svc.listBudgets(MONTH)

      if (operation === 'create') {
        http.createBudgetHttp.mockResolvedValue(item())
        await svc.createBudget({ category_id: ID, month: MONTH, limit_cents: 10000 })
      } else if (operation === 'update') {
        http.updateBudgetHttp.mockResolvedValue(item())
        await svc.updateBudget('b1', { limit_cents: 20000 })
      } else {
        http.deleteBudgetHttp.mockResolvedValue(undefined)
        await svc.deleteBudget('b1')
      }

      release([item({ id: 'stale', spentCents: 8000 })])
      await inflight
      http.listBudgetsHttp.mockResolvedValueOnce([item({ id: 'fresh', spentCents: 100 })])
      const fresh = await svc.listBudgets(MONTH)
      expect(fresh[0]?.id).toBe('fresh')
      expect(http.listBudgetsHttp).toHaveBeenCalledTimes(2)
    },
  )

  it('2 chamadas simultâneas do mesmo mês/token ainda compartilham 1 GET', async () => {
    http.listBudgetsHttp.mockResolvedValue([item()])
    const svc = await freshService()
    const [rowsA, rowsB] = await Promise.all([
      svc.listBudgets(MONTH),
      svc.listBudgets(MONTH),
    ])
    expect(http.listBudgetsHttp).toHaveBeenCalledTimes(1)
    expect(rowsA).toBe(rowsB)
  })
})
