import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearSession, setSession } from '@/session/session'

const ACCOUNT_ID = '11111111-1111-4111-8111-111111111111'
const fetchMock = vi.fn()

function jsonResponse(status: number, body: unknown): Response {
  return {
    status,
    ok: status >= 200 && status < 300,
    json: async () => body,
  } as Response
}

function accountEnvelope() {
  return {
    version: 'v1',
    data: {
      id: ACCOUNT_ID,
      name: 'Itaú • Operacional',
      type: 'checking',
      initialBalanceCents: 123456,
      currentBalanceCents: 123456,
      color: null,
      institution: 'itau',
      agency: '1234',
      accountNumber: '56789',
      accountDigit: '0',
      isDefault: true,
      connectionStatus: 'connected',
    },
  }
}

describe('accounts HTTP — create', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    setSession('access-token', null)
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => {
    clearSession()
    vi.unstubAllGlobals()
  })

  it('envia POST /accounts em camelCase e sem user_id/saldo atual', async () => {
    fetchMock.mockResolvedValue(jsonResponse(201, accountEnvelope()))
    const { createAccount } = await import('@/modules/accounts/service/accounts.service')

    const row = await createAccount({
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

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toMatch(/\/accounts$/)
    expect(init.method).toBe('POST')
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer access-token')
    const body = JSON.parse(String(init.body))
    expect(body).toMatchObject({
      name: 'Itaú • Operacional',
      type: 'checking',
      initialBalanceCents: 123456,
      institution: 'itau',
      agency: '1234',
      accountNumber: '56789',
      accountDigit: '0',
      isDefault: true,
      connectionStatus: 'connected',
    })
    expect(body.user_id).toBeUndefined()
    expect(body.current_balance_cents).toBeUndefined()
    expect(body.currentBalanceCents).toBeUndefined()
    expect(row).toMatchObject({
      id: ACCOUNT_ID,
      name: 'Itaú • Operacional',
      initial_balance_cents: 123456,
      current_balance_cents: 123456,
      is_default: true,
      institution: 'itau',
    })
  })

  it('mapeia 400 nomeando o campo e 409 account-conflict', async () => {
    const { createAccount } = await import('@/modules/accounts/service/accounts.service')

    fetchMock.mockResolvedValueOnce(
      jsonResponse(400, { version: 'v1', field: 'user_id', message: 'campo extra' }),
    )
    await expect(
      createAccount({ name: 'X', type: 'checking', initial_balance_cents: 0 }),
    ).rejects.toThrow('invalid-field:user_id')

    fetchMock.mockResolvedValueOnce(
      jsonResponse(409, { version: 'v1', error: 'account-conflict' }),
    )
    await expect(
      createAccount({ name: 'X', type: 'checking', initial_balance_cents: 0 }),
    ).rejects.toThrow('account-conflict')
  })
})
