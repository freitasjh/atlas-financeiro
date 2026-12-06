// @vitest-environment happy-dom
// RF-07/RF-08/NFR-03 — cliente HTTP v1 de POST /ofx/import via fetchWithAuth.
// Contrato congelado: accountId no topo, 7 chaves por linha, 0 dono/reconciled.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearSession, setSession } from '@/session/session'

const ACCOUNT_ID = '11111111-2222-4333-8444-555555555555'
const fetchMock = vi.fn()

function jsonResponse(status: number, body: unknown): Response {
  return {
    status,
    ok: status >= 200 && status < 300,
    json: async () => body,
  } as Response
}

function row(overrides: Record<string, unknown> = {}) {
  return {
    date: '2026-11-01',
    description: 'PIX RECEBIDO',
    amount_cents: 15000,
    type: 'income' as const,
    category_id: null,
    fitid: 'fit-1',
    dedup_hash: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    ...overrides,
  }
}

function report() {
  return {
    inserted: 2,
    duplicates: 1,
    failed: 0,
    aborted: 0,
    errors: [],
  }
}

describe('ofx-import.http — POST /ofx/import v1', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    setSession('access-token', null)
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => {
    clearSession()
    vi.unstubAllGlobals()
  })

  it('envia Bearer via fetchWithAuth e só as sete chaves da linha', async () => {
    fetchMock.mockResolvedValue(jsonResponse(201, { version: 'v1', data: report() }))
    const { postOfxImport } = await import('../ofx-import.http')

    const result = await postOfxImport(ACCOUNT_ID, [row()])

    expect(result).toEqual(report())
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toMatch(/\/ofx\/import$/)
    expect(init.method).toBe('POST')
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer access-token')
    expect((init.headers as Record<string, string>)['Content-Type']).toBe('application/json')
    const body = JSON.parse(String(init.body))
    expect(body).toEqual({ accountId: ACCOUNT_ID, rows: [row()] })
    expect(Object.keys(body.rows[0])).toHaveLength(7)
    for (const forbidden of ['user_id', 'userId', 'sub', 'tenant_id', 'reconciled', 'is_transfer']) {
      expect(JSON.stringify(body)).not.toContain(forbidden)
    }
  })

  it('preserva os cinco campos do relatório sem perder contador', async () => {
    const partial = { ...report(), failed: 1, aborted: 2, errors: ['chunk-2', 'row-insert'] }
    fetchMock.mockResolvedValue(jsonResponse(201, { version: 'v1', data: partial }))
    const { postOfxImport } = await import('../ofx-import.http')

    expect(await postOfxImport(ACCOUNT_ID, [row()])).toEqual(partial)
  })

  it('401 persistente vira erro nomeado login-required', async () => {
    fetchMock.mockResolvedValue(jsonResponse(401, {}))
    const { postOfxImport, OfxImportError } = await import('../ofx-import.http')

    await expect(postOfxImport(ACCOUNT_ID, [row()])).rejects.toMatchObject({
      name: 'OfxImportError',
      code: 'login-required',
    })
    await expect(postOfxImport(ACCOUNT_ID, [row()])).rejects.toBeInstanceOf(OfxImportError)
  })

  it('400 de limite vira erro nomeado sem corpo cru', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(400, { version: 'v1', field: 'rows', message: 'rows: import-limit-exceeded; dado sensible' }),
    )
    const { postOfxImport } = await import('../ofx-import.http')

    await expect(postOfxImport(ACCOUNT_ID, [row()])).rejects.toMatchObject({
      code: 'import-limit-exceeded',
      message: 'import-limit-exceeded',
    })
  })

  it('400 {error} do limite G1 mapeia código sem ecoar valor sensível do corpo', async () => {
    const sensitive = 'SEGREDO-NAO-ECOAR-12345'
    fetchMock.mockResolvedValue(
      jsonResponse(400, {
        version: 'v1',
        error: 'import-limit-exceeded',
        detail: sensitive,
      }),
    )
    const { postOfxImport, OfxImportError } = await import('../ofx-import.http')

    const error = await postOfxImport(ACCOUNT_ID, [row()]).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(OfxImportError)
    expect(error).toMatchObject({ code: 'import-limit-exceeded', message: 'import-limit-exceeded' })
    expect(JSON.stringify(error)).not.toContain(sensitive)
  })

  it('400 sem código reconhecível continua invalid-field', async () => {
    fetchMock.mockResolvedValue(jsonResponse(400, { version: 'v1', error: 'unknown-code', field: 'rows' }))
    const { postOfxImport } = await import('../ofx-import.http')

    await expect(postOfxImport(ACCOUNT_ID, [row()])).rejects.toMatchObject({ code: 'invalid-field' })
  })

  it('404 de dono vira erro nomeado account-not-found', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(404, { statusCode: 404, message: 'account-not-found', error: 'Not Found' }),
    )
    const { postOfxImport } = await import('../ofx-import.http')

    await expect(postOfxImport(ACCOUNT_ID, [row()])).rejects.toMatchObject({ code: 'account-not-found' })
  })

  it('respeita G1 no cliente: acima de 5000 linhas não faz fetch', async () => {
    const { postOfxImport } = await import('../ofx-import.http')

    await expect(postOfxImport(ACCOUNT_ID, Array.from({ length: 5001 }, () => row()))).rejects.toMatchObject({
      code: 'import-limit-exceeded',
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('descrição >2MB: guard de bytes roda antes do safeParse e nomeia limite', async () => {
    const { postOfxImport } = await import('../ofx-import.http')
    const huge = row({ description: 'x'.repeat(2 * 1024 * 1024) })

    await expect(postOfxImport(ACCOUNT_ID, [huge])).rejects.toMatchObject({
      code: 'import-limit-exceeded',
      message: 'import-limit-exceeded',
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('envelope inválido não vaza corpo: erro nomeado', async () => {
    fetchMock.mockResolvedValue(jsonResponse(201, { version: 'v2', data: report() }))
    const { postOfxImport } = await import('../ofx-import.http')

    await expect(postOfxImport(ACCOUNT_ID, [row()])).rejects.toMatchObject({ code: 'ofx-import-failed' })
  })
})
