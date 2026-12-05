import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearSession, setSession } from '@/session/session'

const ACCOUNT_ID = '11111111-1111-4111-8111-111111111111'
const fetchMock = vi.fn()

function jsonResponse(status: number, body: unknown): Response {
  return { status, ok: status >= 200 && status < 300, json: async () => body } as Response
}

function envelope() {
  return {
    version: 'v1',
    data: {
      id: ACCOUNT_ID,
      name: 'Editada',
      type: 'checking',
      initialBalanceCents: 1000,
      currentBalanceCents: 900,
      color: null,
      institution: 'itau',
      agency: '0001',
      accountNumber: '12345',
      accountDigit: '6',
      isDefault: false,
      connectionStatus: 'manual',
    },
  }
}

describe('accounts HTTP — update', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    setSession('access-token', null)
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => {
    clearSession()
    vi.unstubAllGlobals()
  })

  it('envia PATCH só com metadados e nunca saldo', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, envelope()))
    const { updateAccount } = await import('@/modules/accounts/service/accounts.service')

    const row = await updateAccount(ACCOUNT_ID, {
      name: 'Editada',
      type: 'checking',
      institution: 'itau',
      agency: '0001',
      account_number: '12345',
      account_digit: '6',
    })

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toMatch(new RegExp(`/accounts/${ACCOUNT_ID}$`))
    expect(init.method).toBe('PATCH')
    const body = JSON.parse(String(init.body))
    expect(body).toMatchObject({
      name: 'Editada',
      type: 'checking',
      institution: 'itau',
      agency: '0001',
      accountNumber: '12345',
      accountDigit: '6',
    })
    expect(body.initialBalanceCents).toBeUndefined()
    expect(body.currentBalanceCents).toBeUndefined()
    expect(body.isDefault).toBeUndefined()
    expect(row.current_balance_cents).toBe(900)
  })

  it('mapeia 404 account-not-found', async () => {
    fetchMock.mockResolvedValue(jsonResponse(404, { statusCode: 404 }))
    const { updateAccount } = await import('@/modules/accounts/service/accounts.service')
    await expect(updateAccount(ACCOUNT_ID, { name: 'X', type: 'checking' })).rejects.toThrow(
      'account-not-found',
    )
  })
})
