// @vitest-environment happy-dom
// RF-02/RF-05/RF-08 — fachada OFX: assinaturas estáveis, parsers puros,
// 7 campos por linha, quatro contadores preservados e 0 cliente legado.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const httpMocks = vi.hoisted(() => ({ post: vi.fn() }))

vi.mock('../ofx-import.http', () => ({ postOfxImport: httpMocks.post }))

import {
  confirmOfxImport,
  fetchExistingHashes,
  OFX_IMPORT_CHUNK_SIZE,
  type OfxConfirmRow,
} from '../ofx-import.service'

const ACCOUNT_ID = '11111111-2222-4333-8444-555555555555'

function row(overrides: Partial<OfxConfirmRow> = {}): OfxConfirmRow {
  return {
    id: 'staged-0',
    date: '2026-11-01',
    description: 'PIX RECEBIDO',
    amount_cents: 15000,
    type: 'income',
    category_id: null,
    fitid: 'fit-1',
    dedup_hash: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    selected: true,
    dup: false,
    ...overrides,
  }
}

function hashOf(i: number): string {
  return `${String(i).padStart(63, '0')}f`
}

function emptyReport() {
  return { inserted: 0, duplicates: 0, failed: 0, aborted: 0, errors: [] }
}

beforeEach(() => {
  httpMocks.post.mockReset()
  httpMocks.post.mockResolvedValue(emptyReport())
})

describe('fetchExistingHashes — substituta nomeada do pré-select', () => {
  it('não consulta fonte alguma: dedup é autoridade do POST /ofx/import', async () => {
    expect(await fetchExistingHashes(ACCOUNT_ID, [hashOf(1)])).toEqual(new Set())
    expect(await fetchExistingHashes(ACCOUNT_ID, [])).toEqual(new Set())
    expect(httpMocks.post).not.toHaveBeenCalled()
  })
})

describe('confirmOfxImport — contrato e relatório', () => {
  it('envia accountId + exatamente sete campos por linha, sem identidade ou reconciled', async () => {
    await confirmOfxImport(ACCOUNT_ID, [row({ amount_cents: 2599, category_id: null })])
    const [accountId, rows] = httpMocks.post.mock.calls[0] as [string, Record<string, unknown>[]]
    expect(accountId).toBe(ACCOUNT_ID)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toEqual({
      date: '2026-11-01',
      description: 'PIX RECEBIDO',
      amount_cents: 2599,
      type: 'income',
      category_id: null,
      fitid: 'fit-1',
      dedup_hash: row().dedup_hash,
    })
    expect(Object.keys(rows[0])).toHaveLength(7)
    expect(JSON.stringify(rows)).not.toContain('reconciled')
    expect(JSON.stringify(rows)).not.toContain('user_id')
  })

  it('ignora linhas não selecionadas ou já marcadas dup', async () => {
    await confirmOfxImport(ACCOUNT_ID, [
      row({ id: 'keep' }),
      row({ id: 'unselected', selected: false }),
      row({ id: 'dup', dup: true }),
    ])
    expect(httpMocks.post).toHaveBeenCalledTimes(1)
    expect((httpMocks.post.mock.calls[0] as unknown[])[1]).toHaveLength(1)
  })

  it('conta linha inválida como failed sem enviá-la (ISO civil e hash 64 hex)', async () => {
    const report = await confirmOfxImport(ACCOUNT_ID, [
      row({ id: 'ok' }),
      row({ id: 'bad-date', date: '11/01/2026' }),
      row({ id: 'bad-hash', dedup_hash: 'abc' }),
    ])
    const [, rows] = httpMocks.post.mock.calls[0] as [string, unknown[]]
    expect(rows).toHaveLength(1)
    expect(report.failed).toBe(2)
  })

  it('preserva inserted/duplicates/failed/aborted/errors do backend', async () => {
    httpMocks.post.mockResolvedValue({
      inserted: 2,
      duplicates: 1,
      failed: 1,
      aborted: 3,
      errors: ['chunk-2', 'row-insert'],
    })
    const report = await confirmOfxImport(ACCOUNT_ID, [row(), row(), row(), row()])
    expect(report).toEqual({
      inserted: 2,
      duplicates: 1,
      failed: 1,
      aborted: 3,
      errors: ['chunk-2', 'row-insert'],
    })
  })

  it('chunkSize explícito é respeitado; padrão é 500', async () => {
    await confirmOfxImport(ACCOUNT_ID, [row(), row(), row()], { chunkSize: 1 })
    expect(httpMocks.post).toHaveBeenCalledTimes(3)
    httpMocks.post.mockClear()
    const many = Array.from({ length: 1000 }, (_, i) => row({ id: `s-${i}`, dedup_hash: hashOf(i) }))
    const report = await confirmOfxImport(ACCOUNT_ID, many)
    expect(report.inserted).toBe(0)
    expect(httpMocks.post).toHaveBeenCalledTimes(Math.ceil(1000 / OFX_IMPORT_CHUNK_SIZE))
    expect((httpMocks.post.mock.calls[0] as unknown[])[1]).toHaveLength(500)
  })

  it('erro nomeado aborta chunks seguintes sem expor mensagem crua', async () => {
    httpMocks.post
      .mockResolvedValueOnce({ ...emptyReport(), inserted: 1 })
      .mockRejectedValueOnce(Object.assign(new Error('detalhe sensível'), { code: 'account-not-found' }))
    const report = await confirmOfxImport(ACCOUNT_ID, [row(), row(), row()], { chunkSize: 1 })
    expect(report).toEqual({
      inserted: 1,
      duplicates: 0,
      failed: 1,
      aborted: 1,
      errors: ['account-not-found'],
    })
    expect(httpMocks.post).toHaveBeenCalledTimes(2)
  })

  it('sem linhas selecionadas: zero chamada e relatório zerado', async () => {
    const report = await confirmOfxImport(ACCOUNT_ID, [row({ selected: false }), row({ dup: true })])
    expect(report).toEqual(emptyReport())
    expect(httpMocks.post).not.toHaveBeenCalled()
  })

  it('G1: acima de 5000 linhas nomeia erro e não envia nada', async () => {
    const many = Array.from({ length: 5001 }, (_, i) => row({ id: `s-${i}`, dedup_hash: hashOf(i) }))
    const report = await confirmOfxImport(ACCOUNT_ID, many)
    expect(report).toEqual({ ...emptyReport(), failed: 5001, errors: ['import-limit-exceeded'] })
    expect(httpMocks.post).not.toHaveBeenCalled()
  })
})
