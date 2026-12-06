// ofx-import-nest RF-07/RF-08 — cliente HTTP v1 de POST /ofx/import.
// Dono vem do token (fetchWithAuth); linha confirmada = 7 chaves congeladas.
// Erros são códigos nomeados: nenhum corpo cru chega à fachada ou à tela.
import {
  ofxImportEnvelope,
  ofxImportRequest,
  type OfxImportReport,
  type OfxImportRow,
} from '@/contract/v1'
import { OFX_MAX_BYTES, OFX_MAX_LINES } from '@/lib/ofx/decode'
import { fetchWithAuth } from '@/session/session'

const API_BASE =
  (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ??
  (import.meta.env.DEV ? 'http://localhost:3001' : '')
export const OFX_IMPORT_URL = `${API_BASE}/ofx/import`

export type OfxImportErrorCode =
  | 'login-required'
  | 'import-limit-exceeded'
  | 'invalid-date'
  | 'invalid-dedup'
  | 'account-not-found'
  | 'category-not-found'
  | 'row-insert'
  | `chunk-${number}`
  | 'invalid-field'
  | 'ofx-import-failed'

// Códigos nomeados congelados na SPEC §5.4/§8.2. `chunk-N` é o único padrão
// numerado; os demais são literais. Nenhum texto de payload é devolvido.
const NAMED_CODES: readonly OfxImportErrorCode[] = [
  'login-required',
  'import-limit-exceeded',
  'invalid-date',
  'invalid-dedup',
  'account-not-found',
  'category-not-found',
  'row-insert',
]
const CHUNK_CODE = /^chunk-\d+$/

export class OfxImportError extends Error {
  readonly code: OfxImportErrorCode

  constructor(code: OfxImportErrorCode) {
    super(code)
    this.name = 'OfxImportError'
    this.code = code
  }
}

function namedCodeIn(value: unknown): OfxImportErrorCode | null {
  if (typeof value !== 'string') return null
  const text = value.trim()
  const literal = NAMED_CODES.find((code) => text.includes(code))
  if (literal) return literal
  const chunk = CHUNK_CODE.exec(text)
  return chunk ? (chunk[0] as `chunk-${number}`) : null
}

/** Lê `error`/`message`/`field` em qualquer envelope; nunca devolve o valor lido. */
function namedText(body: unknown): string | null {
  if (typeof body === 'string') return body
  if (!body || typeof body !== 'object') return null
  const parts = ['error', 'message', 'field']
    .map((key) => (body as Record<string, unknown>)[key])
    .filter((value): value is string => typeof value === 'string')
  return parts.length > 0 ? parts.join(' ') : null
}

async function errorFromResponse(response: Response): Promise<OfxImportError> {
  if (response.status === 401) return new OfxImportError('login-required')
  let body: unknown = null
  try {
    body = await response.json()
  } catch {
    // Sem corpo: erro permanece nomeado pela classe, não pelo texto.
  }
  const named = namedCodeIn(namedText(body))
  if (named) return new OfxImportError(named)
  if (response.status === 400) return new OfxImportError('invalid-field')
  if (response.status === 404) return new OfxImportError('account-not-found')
  return new OfxImportError('ofx-import-failed')
}

/** POST /ofx/import: valida envelope v1, projeta só o relatório congelado. */
export async function postOfxImport(accountId: string, rows: OfxImportRow[]): Promise<OfxImportReport> {
  if (rows.length > OFX_MAX_LINES) throw new OfxImportError('import-limit-exceeded')

  // G1 primeiro: um campo >2MB é `too_big` no zod, que viraria `invalid-field`.
  const raw = { accountId, rows }
  const rawBytes = new TextEncoder().encode(JSON.stringify(raw)).byteLength
  if (rawBytes > OFX_MAX_BYTES) throw new OfxImportError('import-limit-exceeded')

  const request = ofxImportRequest.safeParse(raw)
  if (!request.success) {
    const text = JSON.stringify(request.error.issues)
    const named = namedCodeIn(text) ?? 'invalid-field'
    throw new OfxImportError(named)
  }

  const body = JSON.stringify(request.data)

  const response = await fetchWithAuth(OFX_IMPORT_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  })
  if (response.status === 401) throw new OfxImportError('login-required')
  if (!response.ok) throw await errorFromResponse(response)

  let payload: unknown = null
  try {
    payload = await response.json()
  } catch {
    throw new OfxImportError('ofx-import-failed')
  }
  const parsed = ofxImportEnvelope.safeParse(payload)
  if (!parsed.success) throw new OfxImportError('ofx-import-failed')
  return parsed.data.data
}
