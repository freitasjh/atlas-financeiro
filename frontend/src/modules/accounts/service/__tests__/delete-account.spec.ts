import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearSession, setSession } from '@/session/session'

const ACCOUNT_ID = '11111111-1111-4111-8111-111111111111'
const fetchMock = vi.fn()

function jsonResponse(status: number, body: unknown = null): Response {
  return { status, ok: status >= 200 && status < 300, json: async () => body } as Response
}

describe('accounts HTTP — delete', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    setSession('access-token', null)
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => {
    clearSession()
    vi.unstubAllGlobals()
  })

  it('204 remove sem ler corpo', async () => {
    fetchMock.mockResolvedValue(jsonResponse(204))
    const { deleteAccount } = await import('@/modules/accounts/service/accounts.service')
    await expect(deleteAccount(ACCOUNT_ID)).resolves.toBeUndefined()
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toMatch(new RegExp(`/accounts/${ACCOUNT_ID}$`))
    expect(init.method).toBe('DELETE')
  })

  it('409 account-has-history e account-conflict', async () => {
    const { deleteAccount } = await import('@/modules/accounts/service/accounts.service')

    fetchMock.mockResolvedValueOnce(
      jsonResponse(409, { version: 'v1', error: 'account-has-history' }),
    )
    await expect(deleteAccount(ACCOUNT_ID)).rejects.toThrow('account-has-history')

    fetchMock.mockResolvedValueOnce(
      jsonResponse(409, { version: 'v1', error: 'account-conflict' }),
    )
    await expect(deleteAccount(ACCOUNT_ID)).rejects.toThrow('account-conflict')
  })

  it('404 account-not-found', async () => {
    fetchMock.mockResolvedValue(jsonResponse(404, { statusCode: 404 }))
    const { deleteAccount } = await import('@/modules/accounts/service/accounts.service')
    await expect(deleteAccount(ACCOUNT_ID)).rejects.toThrow('account-not-found')
  })
})
