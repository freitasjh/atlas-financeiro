import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// auth-flows-nest RF-01/RF-05/RF-06/RF-07 — TDD FIRST.
// Única borda HTTP dos três fluxos: verbos/rotas do contrato v1 aditivo,
// envelopes validados e erros nomeados sem PII. Nenhuma chamada direta a fetch.
const sessionMocks = vi.hoisted(() => ({ fetchWithAuth: vi.fn() }))
vi.mock('@/session/session', () => sessionMocks)

import {
  AuthFlowRequestError,
  getPasswordIntent,
  postPasswordChange,
  postPasswordSet,
  postRecoveryIntrospect,
  postRecoveryRequest,
  postSignup,
} from '@/modules/auth/service/auth-flows.http'

const INTENT_ID = '3f2504e0-4f89-41d3-9a0c-0305e82c3301'
const PASSWORD = 'senha com espaço é'

function stub(status: number, body?: unknown, headers: Record<string, string> = {}): void {
  sessionMocks.fetchWithAuth.mockResolvedValueOnce({
    status,
    ok: status >= 200 && status < 300,
    headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
    json: async () => body,
  })
}

function lastUrl(): string {
  return String(sessionMocks.fetchWithAuth.mock.calls.at(-1)?.[0])
}

function lastInit(): RequestInit {
  return (sessionMocks.fetchWithAuth.mock.calls.at(-1)?.[1] ?? {}) as RequestInit
}

function bodyOf(): Record<string, unknown> {
  return JSON.parse(String(lastInit().body ?? '{}')) as Record<string, unknown>
}

beforeEach(() => {
  sessionMocks.fetchWithAuth.mockReset()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('auth-flows.http — signup invite-only', () => {
  it('POST /auth/signup envia somente os quatro campos do contrato v1', async () => {
    stub(201, { version: 'v1', data: { accepted: true } })
    const result = await postSignup({
      email: 'pessoa@atlas.test',
      password: PASSWORD,
      kind: 'pf',
      document: '52998224725',
    })
    expect(result).toEqual({ status: 201, retryAfterSeconds: null })
    expect(lastUrl()).toMatch(/\/auth\/signup$/)
    expect(lastInit().method).toBe('POST')
    expect(bodyOf()).toEqual({
      email: 'pessoa@atlas.test',
      password: PASSWORD,
      kind: 'pf',
      document: '52998224725',
    })
  })

  it('não envia dono, perfil ou campos de tenant mesmo que venham no payload', async () => {
    stub(400, { version: 'v1', error: 'invalid-field', field: 'user_id' })
    await postSignup({
      email: 'pessoa@atlas.test',
      password: PASSWORD,
      kind: 'pf',
      document: '52998224725',
      user_id: 'outro',
      razaoSocial: 'Maria',
    } as never)
    const body = bodyOf()
    expect(body).not.toHaveProperty('user_id')
    expect(body).not.toHaveProperty('razaoSocial')
    expect(body).not.toHaveProperty('tenant_id')
  })

  it('201 para convite ausente e duplicata são o mesmo resultado da UI', async () => {
    stub(201, { version: 'v1', data: { accepted: true } })
    const a = await postSignup({ email: 'a@atlas.test', password: PASSWORD, kind: 'pf', document: '52998224725' })
    stub(201, { version: 'v1', data: { accepted: true } })
    const b = await postSignup({ email: 'b@atlas.test', password: PASSWORD, kind: 'pf', document: '52998224725' })
    expect(a).toEqual(b)
  })

  it('429 devolve Retry-After e 400/erro de rede não expõem o envelope', async () => {
    stub(429, { version: 'v1', error: 'rate-limited', field: 'email' }, { 'retry-after': '7' })
    expect(await postSignup({ email: 'a@atlas.test', password: PASSWORD, kind: 'pf', document: '52998224725' })).toEqual({
      status: 429,
      retryAfterSeconds: 7,
    })
    stub(400, { version: 'v1', error: 'invalid-field', field: 'document' })
    expect(await postSignup({ email: 'a@atlas.test', password: PASSWORD, kind: 'pf', document: '52998224725' })).toEqual({
      status: 400,
      retryAfterSeconds: null,
    })
    sessionMocks.fetchWithAuth.mockRejectedValueOnce(new Error('fetch failed user_id=secreto'))
    expect(await postSignup({ email: 'a@atlas.test', password: PASSWORD, kind: 'pf', document: '52998224725' })).toEqual({
      status: 0,
      retryAfterSeconds: null,
    })
  })
})

describe('auth-flows.http — recuperação', () => {
  it('POST /auth/recovery/request devolve 202 idêntico sem token no corpo', async () => {
    stub(202, { version: 'v1', data: { accepted: true } })
    await expect(postRecoveryRequest('pessoa@atlas.test')).resolves.toEqual({
      status: 202,
      retryAfterSeconds: null,
    })
    expect(lastUrl()).toMatch(/\/auth\/recovery\/request$/)
    expect(bodyOf()).toEqual({ email: 'pessoa@atlas.test' })
    expect(bodyOf()).not.toHaveProperty('token')
  })

  it('introspecta token opaco no body e devolve intentId/origem/expiraEm', async () => {
    stub(200, {
      version: 'v1',
      data: { intentId: INTENT_ID, origem: 'recuperacao', expiraEm: '2026-12-06T00:15:00.000Z' },
    })
    const data = await postRecoveryIntrospect('opaco-xyz')
    expect(data).toEqual({
      intentId: INTENT_ID,
      origem: 'recuperacao',
      expiraEm: '2026-12-06T00:15:00.000Z',
    })
    expect(lastUrl()).toMatch(/\/auth\/recovery\/introspect$/)
    expect(bodyOf()).toEqual({ token: 'opaco-xyz' })
    expect(lastUrl()).not.toContain('opaco-xyz')
  })

  it('mapeia 410 expirado/usado/invalido para razões nomeadas sem PII', async () => {
    for (const [code, reason] of [
      ['intent-expired', 'expired'],
      ['intent-used', 'consumed'],
      ['intent-invalid', 'invalid'],
    ] as const) {
      stub(410, { version: 'v1', error: code })
      await expect(postRecoveryIntrospect('opaco')).rejects.toMatchObject({ reason })
    }
  })
})

describe('auth-flows.http — definição e troca', () => {
  it('GET /auth/password/intent lê estado sem token e devolve null quando ausente', async () => {
    stub(200, {
      version: 'v1',
      data: { origem: 'convite', estado: 'ativo', expiraEm: '2026-12-06T00:15:00.000Z' },
    })
    await expect(getPasswordIntent()).resolves.toMatchObject({ origem: 'convite', estado: 'ativo' })
    expect(lastUrl()).toMatch(/\/auth\/password\/intent$/)
    expect(lastInit().method).toBe('GET')
    expect(lastInit().body).toBeUndefined()

    stub(410, { version: 'v1', error: 'intent-invalid' })
    await expect(getPasswordIntent()).resolves.toBeNull()
  })

  it('após 410 e introspecção válida, GET /auth/password/intent refetch sem cache', async () => {
    stub(410, { version: 'v1', error: 'intent-invalid' })
    await expect(getPasswordIntent()).resolves.toBeNull()

    stub(200, {
      version: 'v1',
      data: { intentId: INTENT_ID, origem: 'recuperacao', expiraEm: '2026-12-06T00:15:00.000Z' },
    })
    await expect(postRecoveryIntrospect('opaco-xyz')).resolves.toMatchObject({ intentId: INTENT_ID })

    stub(200, {
      version: 'v1',
      data: { origem: 'recuperacao', estado: 'ativo', expiraEm: '2026-12-06T00:15:00.000Z' },
    })
    await expect(getPasswordIntent()).resolves.toMatchObject({ origem: 'recuperacao', estado: 'ativo' })
    expect(lastUrl()).toMatch(/\/auth\/password\/intent$/)
    expect(lastInit()).toMatchObject({ method: 'GET', cache: 'no-store' })
  })

  it('POST /auth/password/set envia intentId/token/password e aceita ACK v1', async () => {
    stub(200, { version: 'v1', data: { updated: true } })
    await expect(postPasswordSet({ intentId: INTENT_ID, token: 'opaco', password: PASSWORD })).resolves.toBeUndefined()
    expect(lastUrl()).toMatch(/\/auth\/password\/set$/)
    expect(bodyOf()).toEqual({ intentId: INTENT_ID, token: 'opaco', password: PASSWORD })
  })

  it('POST /auth/password/change rejeita senha atual errada com erro nomeado', async () => {
    stub(401, { version: 'v1', error: 'password-invalid' })
    await expect(postPasswordChange({ currentPassword: 'errada', password: PASSWORD })).rejects.toMatchObject({
      reason: 'password-invalid',
    })
    expect(lastUrl()).toMatch(/\/auth\/password\/change$/)
    expect(bodyOf()).not.toHaveProperty('sub')
  })

  it('senha de 14 code points é recusada no cliente antes do request', async () => {
    await expect(
      postPasswordChange({ currentPassword: 'atual', password: 'é'.repeat(13) + 'a' }),
    ).rejects.toBeInstanceOf(AuthFlowRequestError)
    expect(sessionMocks.fetchWithAuth).not.toHaveBeenCalled()
  })

  it('senha de 15 code points com espaço e Unicode é aceita', async () => {
    stub(200, { version: 'v1', data: { updated: true } })
    await expect(
      postPasswordChange({ currentPassword: 'atual', password: 'é a'.repeat(5) }),
    ).resolves.toBeUndefined()
  })
})
