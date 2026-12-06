// budgets-nest RF-06 — cliente HTTP v1: fetchWithAuth, schemas reais e 409 tipado.
// Nenhuma dívida herdada, nenhuma identidade no payload, nenhum recálculo.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ fetchWithAuth: vi.fn() }))
vi.mock('@/session/session', () => ({ fetchWithAuth: auth.fetchWithAuth }))

const ID = '123e4567-e89b-12d3-a456-426614174000'
const MONTH = '2026-11-01'

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

beforeEach(() => {
  auth.fetchWithAuth.mockReset()
})

describe('whenBudgetsHttpReads_thenContractV1IsAuthoritative', () => {
  it('GET ?month usa fetchWithAuth e devolve spentCents do envelope', async () => {
    auth.fetchWithAuth.mockResolvedValue(
      json({
        version: 'v1',
        data: [{ id: ID, categoryId: ID, month: MONTH, limitCents: 10000, spentCents: 8000 }],
      }),
    )
    const { listBudgetsHttp } = await import('../budgets.http')
    const items = await listBudgetsHttp(MONTH)
    expect(auth.fetchWithAuth).toHaveBeenCalledTimes(1)
    const [url, init] = auth.fetchWithAuth.mock.calls[0] as [string, RequestInit]
    expect(url).toMatch(/\/budgets\?month=2026-11-01$/)
    expect(init.method).toBe('GET')
    expect(Object.keys(init.headers ?? {})).not.toContain('Authorization')
    expect(items).toEqual([
      { id: ID, categoryId: ID, month: MONTH, limitCents: 10000, spentCents: 8000 },
    ])
  })

  it('recusa mês fora de YYYY-MM-01 sem sair na rede', async () => {
    const { listBudgetsHttp } = await import('../budgets.http')
    await expect(listBudgetsHttp('2026-11-15')).rejects.toThrow()
    expect(auth.fetchWithAuth).not.toHaveBeenCalled()
  })

  it('envelope inválido falha fechado', async () => {
    auth.fetchWithAuth.mockResolvedValue(json({ version: 'v2', data: [] }))
    const { listBudgetsHttp } = await import('../budgets.http')
    await expect(listBudgetsHttp(MONTH)).rejects.toThrow('invalid-envelope')
  })
})

describe('whenBudgetsHttpWrites_thenOnlyFrozenFieldsAreSent', () => {
  it('POST envia categoryId/month/limitCents — sem dono, id ou tenant', async () => {
    auth.fetchWithAuth.mockResolvedValue(
      json({ version: 'v1', data: { id: ID, categoryId: ID, month: MONTH, limitCents: 15000 } }, 201),
    )
    const { createBudgetHttp } = await import('../budgets.http')
    const item = await createBudgetHttp({ categoryId: ID, month: MONTH, limitCents: 15000 })
    const [url, init] = auth.fetchWithAuth.mock.calls[0] as [string, RequestInit]
    expect(url).toMatch(/\/budgets$/)
    expect(init.method).toBe('POST')
    const body = JSON.parse(String(init.body)) as Record<string, unknown>
    expect(Object.keys(body).sort()).toEqual(['categoryId', 'limitCents', 'month'])
    for (const banned of ['user_id', 'userId', 'tenant_id', 'sub', 'id', 'spentCents']) {
      expect(body).not.toHaveProperty(banned)
    }
    expect(item.limitCents).toBe(15000)
  })

  it('PATCH :id envia só os campos fornecidos e rejeita corpo vazio', async () => {
    const { updateBudgetHttp } = await import('../budgets.http')
    await expect(updateBudgetHttp(ID, {})).rejects.toThrow()
    auth.fetchWithAuth.mockResolvedValue(
      json({ version: 'v1', data: { id: ID, categoryId: ID, month: MONTH, limitCents: 20000 } }),
    )
    await updateBudgetHttp(ID, { limitCents: 20000 })
    const [url, init] = auth.fetchWithAuth.mock.calls[0] as [string, RequestInit]
    expect(url).toMatch(new RegExp(`/budgets/${ID}$`))
    expect(init.method).toBe('PATCH')
    expect(JSON.parse(String(init.body))).toEqual({ limitCents: 20000 })
  })

  it('DELETE :id é 204 sem corpo', async () => {
    auth.fetchWithAuth.mockResolvedValue(new Response(null, { status: 204 }))
    const { deleteBudgetHttp } = await import('../budgets.http')
    await expect(deleteBudgetHttp(ID)).resolves.toBeUndefined()
    const [url, init] = auth.fetchWithAuth.mock.calls[0] as [string, RequestInit]
    expect(url).toMatch(new RegExp(`/budgets/${ID}$`))
    expect(init.method).toBe('DELETE')
    expect(init.body).toBeUndefined()
  })
})

describe('whenBudgetsHttpReceivesErrors_thenOnlyTypedCodesNameThem', () => {
  it('409 budget-conflict ⇒ BudgetAlreadyExistsError', async () => {
    auth.fetchWithAuth.mockResolvedValue(json({ version: 'v1', error: 'budget-conflict' }, 409))
    const { createBudgetHttp, BudgetAlreadyExistsError } = await import('../budgets.http')
    const error = await createBudgetHttp({
      categoryId: ID,
      month: MONTH,
      limitCents: 15000,
    }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(BudgetAlreadyExistsError)
    expect((error as Error).message).toBe('budget-already-exists')
  })

  it('409 com outro code não vira duplicata; substring de mensagem não é autoridade', async () => {
    auth.fetchWithAuth.mockResolvedValue(
      json(
        {
          version: 'v1',
          error: 'other-conflict',
          message: 'budgets_user_category_month_key 23505',
        },
        409,
      ),
    )
    const { createBudgetHttp, BudgetAlreadyExistsError } = await import('../budgets.http')
    const error = await createBudgetHttp({
      categoryId: ID,
      month: MONTH,
      limitCents: 15000,
    }).catch((e: unknown) => e)
    expect(error).not.toBeInstanceOf(BudgetAlreadyExistsError)
  })

  it('400 nomeia o campo sem devolver a mensagem crua', async () => {
    auth.fetchWithAuth.mockResolvedValue(
      json({ version: 'v1', field: 'limitCents', message: 'detalhe técnico' }, 400),
    )
    const { createBudgetHttp, BudgetFieldError } = await import('../budgets.http')
    const error = await createBudgetHttp({
      categoryId: ID,
      month: MONTH,
      limitCents: 15000,
    }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(BudgetFieldError)
    expect((error as Error).message).not.toContain('detalhe técnico')
  })

  it('401 persistente é login-required (wrapper já fez 1 refresh)', async () => {
    auth.fetchWithAuth.mockResolvedValue(new Response(null, { status: 401 }))
    const { listBudgetsHttp } = await import('../budgets.http')
    await expect(listBudgetsHttp(MONTH)).rejects.toThrow('login-required')
  })
})
