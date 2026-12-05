import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearSession, setSession } from '@/session/session'

// Invariante nova (accounts D): update só edita metadados. Saldo é escrito
// exclusivamente pelo recalc de transactions no Nest; o browser não calcula
// nem envia saldo no PATCH.

const ACCOUNT_ID = '11111111-2222-4333-8444-555555555555'
const fetchMock = vi.fn()
const supabaseFrom = vi.fn()

vi.mock('@/lib/supabase', () => ({
  supabase: { from: supabaseFrom, auth: { getUser: vi.fn() } },
}))

function jsonResponse(status: number, body: unknown): Response {
  return { status, ok: status >= 200 && status < 300, json: async () => body } as Response
}

describe('accounts update — saldo é escritor único do recalc no Nest', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    supabaseFrom.mockReset()
    setSession('access-token', null)
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => {
    clearSession()
    vi.unstubAllGlobals()
  })

  it('não lê nem envia saldo no PATCH e não toca Supabase', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(200, {
        version: 'v1',
        data: {
          id: ACCOUNT_ID,
          name: 'Editada',
          type: 'checking',
          initialBalanceCents: 10000,
          currentBalanceCents: 7500,
          color: null,
          institution: null,
          agency: null,
          accountNumber: null,
          accountDigit: null,
          isDefault: false,
          connectionStatus: 'manual',
        },
      }),
    )
    const { updateAccount } = await import('@/modules/accounts/service/accounts.service')

    const row = await updateAccount(ACCOUNT_ID, { name: 'Editada', type: 'checking' })

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    const body = JSON.parse(String(init.body))
    expect(body).toEqual({ name: 'Editada', type: 'checking' })
    expect(JSON.stringify(body)).not.toMatch(/balance/i)
    expect(row.current_balance_cents).toBe(7500)
    expect(supabaseFrom).not.toHaveBeenCalled()
  })
})
