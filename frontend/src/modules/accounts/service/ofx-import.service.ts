// ofx-import-nest RF-08 — fachada de assinaturas estáveis. Parsers puros
// permanecem no cliente; persistência, dedup e recalc são da borda Nest.
// Zero cliente legado neste fluxo: a única escrita é POST /ofx/import.
import { z } from 'zod'
import type { OfxImportRow } from '@/contract/v1'
import { OFX_MAX_LINES } from '@/lib/ofx/decode'
import { postOfxImport } from './ofx-import.http'

/** Tamanho do lote por request (mesmo valor da borda). */
export const OFX_IMPORT_CHUNK_SIZE = 500

const confirmRowSchema = z.strictObject({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'invalid-date'),
  description: z.string().trim().min(1).max(240),
  amount_cents: z.number().int().nonnegative(),
  type: z.enum(['income', 'expense']),
  category_id: z.string().nullable(),
  fitid: z.string().max(128).nullable(),
  dedup_hash: z.string().regex(/^[0-9a-f]{64}$/, 'invalid-dedup'),
})

export interface OfxConfirmRow {
  id: string
  date: string
  description: string
  amount_cents: number
  type: 'income' | 'expense'
  category_id: string | null
  fitid: string | null
  dedup_hash: string
  selected: boolean
  dup: boolean
}

export interface OfxImportReport {
  inserted: number
  duplicates: number
  failed: number
  aborted: number
  errors: string[]
}

export interface ConfirmOptions {
  chunkSize?: number
}

function chunkOf<T>(items: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

function namedCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code
  return typeof code === 'string' ? code : 'ofx-import-failed'
}

/**
 * Substituta nomeada do pré-select: o backend é a autoridade de dedup
 * (UNIQUE parcial por dono, hash 64 hex) e devolve `duplicates` no relatório.
 * Assinatura preservada para a tela; nenhuma consulta ao cliente antigo.
 */
export async function fetchExistingHashes(_accountId: string, _hashes: string[]): Promise<Set<string>> {
  return new Set<string>()
}

/**
 * Valida linhas no cliente, envia lotes confirmados via `postOfxImport` e
 * preserva os quatro contadores + `errors`. Erro nomeado em um lote conta o
 * payload perdido em `failed` e os lotes seguintes em `aborted`.
 */
export async function confirmOfxImport(
  accountId: string,
  rows: OfxConfirmRow[],
  options: ConfirmOptions = {},
): Promise<OfxImportReport> {
  const report: OfxImportReport = { inserted: 0, duplicates: 0, failed: 0, aborted: 0, errors: [] }
  const selected = rows.filter((row) => row.selected && !row.dup)
  if (selected.length > OFX_MAX_LINES) {
    return { ...report, failed: selected.length, errors: ['import-limit-exceeded'] }
  }

  const chunkSize = options.chunkSize ?? OFX_IMPORT_CHUNK_SIZE
  const validated = chunkOf(selected, chunkSize).map((chunk) => {
    const payload: OfxImportRow[] = []
    let invalid = 0
    for (const row of chunk) {
      const parsed = confirmRowSchema.safeParse({
        date: row.date,
        description: row.description,
        amount_cents: row.amount_cents,
        type: row.type,
        category_id: row.category_id,
        fitid: row.fitid,
        dedup_hash: row.dedup_hash,
      })
      if (!parsed.success) {
        invalid += 1
        continue
      }
      payload.push(parsed.data)
    }
    return { payload, invalid }
  })
  report.failed += validated.reduce((total, item) => total + item.invalid, 0)

  for (let index = 0; index < validated.length; index += 1) {
    const { payload } = validated[index]
    if (payload.length === 0) continue
    try {
      const partial = await postOfxImport(accountId, payload)
      report.inserted += partial.inserted
      report.duplicates += partial.duplicates
      report.failed += partial.failed
      report.aborted += partial.aborted
      report.errors.push(...partial.errors)
    } catch (error) {
      report.failed += payload.length
      report.aborted += validated
        .slice(index + 1)
        .reduce((total, item) => total + item.payload.length, 0)
      report.errors.push(namedCode(error))
      break
    }
  }
  return report
}
