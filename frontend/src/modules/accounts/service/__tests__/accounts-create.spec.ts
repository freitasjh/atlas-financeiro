import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { clearSession, currentSession, setSession } from '@/session/session'

// RF-06 / RF-03 — criação de conta com campos do template.
// Prova: institution/agency/account_number/account_digit chegam em snake_case,
// saldo viaja em cents inteiros e a conta principal é promovida por HTTP
// (`POST /accounts/set-default`), nunca mais pela RPC Supabase. O insert segue
// em Supabase nesta fatia; somente a promoção migra.

const ACCOUNT_ID = '11111111-1111-4111-8111-111111111111'

const sbMocks = vi.hoisted(() => ({ from: vi.fn(), getUser: vi.fn(), rpc: vi.fn() }))
const fetchMock = vi.fn()

vi.mock('@/lib/supabase', () => ({
  supabase: { from: sbMocks.from, rpc: sbMocks.rpc, auth: { getUser: sbMocks.getUser } },
}))

interface Spies {
  inserted: Record<string, unknown>[]
}

function httpResponse(status: number): Response {
  return { status, ok: status >= 200 && status < 300 } as Response
}

function setupCreate(
  rows: Spies,
  options: { insertError?: unknown; promotionStatus?: number } = {},
): void {
  sbMocks.from.mockImplementation(() => ({
    insert: (payload: Record<string, unknown>) => {
      rows.inserted.push(payload)
      return {
        select: () => ({
          single: async () => ({
            data: options.insertError ? null : { ...payload, id: ACCOUNT_ID },
            error: options.insertError ?? null,
          }),
        }),
      }
    },
  }))
  fetchMock.mockResolvedValue(httpResponse(options.promotionStatus ?? 204))
}

function lastPromotionCall(): [unknown, RequestInit | undefined] {
  return fetchMock.mock.calls[0] as [unknown, RequestInit | undefined]
}

describe('whenCreateAccountWithTemplateFields_thenInsertCarriesIdentityInCents', () => {
  beforeEach(() => {
    sbMocks.from.mockReset()
    sbMocks.getUser.mockReset()
    sbMocks.rpc.mockReset()
    fetchMock.mockReset()
    sbMocks.getUser.mockResolvedValue({ data: { user: { id: 'u1' } } })
    setSession('access-token', null)
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    clearSession()
    vi.unstubAllGlobals()
  })

  it('persiste institution/agency/account_number/account_digit/connection_status', async () => {
    const rows: Spies = { inserted: [] }
    setupCreate(rows)
    const { createAccount } = await import('@/modules/accounts/service/accounts.service')

    await createAccount({
      name: 'Itaú • Operacional',
      type: 'checking',
      initial_balance_cents: 123456,
      institution: 'itau',
      agency: '1234',
      account_number: '56789',
      account_digit: '0',
      is_default: true,
      connection_status: 'connected',
    })

    expect(rows.inserted).toHaveLength(1)
    const payload = rows.inserted[0]
    expect(payload).toMatchObject({
      user_id: 'u1',
      name: 'Itaú • Operacional',
      type: 'checking',
      initial_balance_cents: 123456,
      current_balance_cents: 123456,
      institution: 'itau',
      agency: '1234',
      account_number: '56789',
      account_digit: '0',
      connection_status: 'connected',
    })
    expect(Number.isInteger(payload.initial_balance_cents as number)).toBe(true)
  })

  it('conta principal nasce sem a flag e é promovida por POST /accounts/set-default', async () => {
    const rows: Spies = { inserted: [] }
    setupCreate(rows, { promotionStatus: 204 })
    const { createAccount } = await import('@/modules/accounts/service/accounts.service')

    const row = await createAccount({
      name: 'Nova principal',
      type: 'checking',
      initial_balance_cents: 0,
      is_default: true,
    })

    expect(rows.inserted[0]).toMatchObject({ is_default: false })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = lastPromotionCall()
    expect(String(url)).toMatch(/\/accounts\/set-default$/)
    expect(init).toMatchObject({
      method: 'POST',
      credentials: 'omit',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer access-token',
      },
      body: JSON.stringify({ accountId: ACCOUNT_ID }),
    })

    // 204 sem corpo: nenhuma leitura de body é tentada nem erro é lançado.
    expect(row.is_default).toBe(true)
  })

  it('promoção não usa mais supabase.rpc (0 chamadas em sucesso)', async () => {
    const rows: Spies = { inserted: [] }
    setupCreate(rows, { promotionStatus: 204 })
    const { createAccount } = await import('@/modules/accounts/service/accounts.service')

    await createAccount({
      name: 'Nova principal',
      type: 'checking',
      initial_balance_cents: 0,
      is_default: true,
    })

    expect(sbMocks.rpc).not.toHaveBeenCalled()
  })

  it('401 chama onUnauthorized() e exige login (sessão limpa)', async () => {
    const rows: Spies = { inserted: [] }
    setupCreate(rows, { promotionStatus: 401 })
    const { createAccount } = await import('@/modules/accounts/service/accounts.service')

    await expect(
      createAccount({
        name: 'Nova principal',
        type: 'checking',
        initial_balance_cents: 0,
        is_default: true,
      }),
    ).rejects.toThrow('unauthenticated')

    expect(currentSession()).toBeNull()
    expect(sbMocks.rpc).not.toHaveBeenCalled()
  })

  it('404 propaga o erro account-not-found', async () => {
    const rows: Spies = { inserted: [] }
    setupCreate(rows, { promotionStatus: 404 })
    const { createAccount } = await import('@/modules/accounts/service/accounts.service')

    await expect(
      createAccount({
        name: 'Nova principal',
        type: 'checking',
        initial_balance_cents: 0,
        is_default: true,
      }),
    ).rejects.toThrow('account-not-found')

    expect(currentSession()).not.toBeNull()
    expect(sbMocks.rpc).not.toHaveBeenCalled()
  })

  it('sem is_default não chama a promoção HTTP nem a RPC', async () => {
    const rows: Spies = { inserted: [] }
    setupCreate(rows)
    const { createAccount } = await import('@/modules/accounts/service/accounts.service')

    await createAccount({
      name: 'Caixa Físico',
      type: 'physical_cash',
      initial_balance_cents: 0,
      institution: 'cash',
      is_default: false,
      connection_status: 'manual',
    })

    expect(rows.inserted[0]).toMatchObject({ is_default: false, connection_status: 'manual' })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(sbMocks.rpc).not.toHaveBeenCalled()
  })

  it('recusa saldo inicial fracionário (RN01) sem escrever nada', async () => {
    const rows: Spies = { inserted: [] }
    setupCreate(rows)
    const { createAccount } = await import('@/modules/accounts/service/accounts.service')

    await expect(
      createAccount({
        name: 'Conta inválida',
        type: 'checking',
        initial_balance_cents: 10.5,
      }),
    ).rejects.toThrow()

    expect(rows.inserted).toEqual([])
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('propaga erro do insert da conta sem tentar promover', async () => {
    const rows: Spies = { inserted: [] }
    setupCreate(rows, { insertError: { message: 'ux_accounts_user_default' } })
    const { createAccount } = await import('@/modules/accounts/service/accounts.service')

    await expect(
      createAccount({
        name: 'Nova principal',
        type: 'checking',
        initial_balance_cents: 0,
        is_default: true,
      }),
    ).rejects.toEqual({ message: 'ux_accounts_user_default' })

    expect(fetchMock).not.toHaveBeenCalled()
    expect(sbMocks.rpc).not.toHaveBeenCalled()
  })

  it('o service não referencia mais supabase.rpc/set_default_account na promoção', () => {
    const here = dirname(fileURLToPath(import.meta.url))
    const source = readFileSync(resolve(here, '..', 'accounts.service.ts'), 'utf8')
    expect(source).not.toContain('supabase.rpc')
    expect(source).not.toContain('set_default_account')
  })
})
