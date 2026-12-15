// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { adminInviteDeletionEnvelope, adminInviteEnvelope, adminInviteRequest } from "@/contract/v1"
import { clearInternalTokens, setInternalTokens } from "../internal-http"
import {
  deleteInvitedUserInternalHttp,
  InternalAdminWriteError,
  inviteUserInternalHttp,
  writeInternalHttp,
} from "../internal-writes.http"

const USER = "22222222-2222-4222-8222-222222222222"
const EMAIL = "convidado-teste@example.invalid"

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  })
}

let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  clearInternalTokens()
  setInternalTokens({ access: "access-1", refresh: "refresh-1" })
  fetchMock = vi.fn()
  vi.stubGlobal("fetch", fetchMock)
})

afterEach(() => {
  clearInternalTokens()
  vi.unstubAllGlobals()
})

function lastCall(): [string, RequestInit] {
  return fetchMock.mock.calls[0] as [string, RequestInit]
}

describe("whenContractIsReexported_thenInviteSchemasParseStrictly", () => {
  it("POST leva só email; dono rejeitado nomeando o campo", () => {
    expect(adminInviteRequest.safeParse({ email: EMAIL }).success).toBe(true)
    const owned = adminInviteRequest.safeParse({ email: EMAIL, userId: USER })
    expect(owned.success).toBe(false)
    expect(JSON.stringify(owned.success ? null : owned.error.issues)).toContain("userId")
  })

  it("envelopes aceitam as formas observáveis e rejeitam state fora do enum", () => {
    expect(adminInviteEnvelope.safeParse({ version: "v1", data: { userId: USER, state: "invited" } }).success).toBe(true)
    expect(adminInviteEnvelope.safeParse({ version: "v1", data: { userId: USER, state: "other" } }).success).toBe(false)
    expect(adminInviteDeletionEnvelope.safeParse({ version: "v1", data: { ok: true } }).success).toBe(true)
  })
})

describe("whenInviteIsCalled_thenHttpV1PostCarriesOnlyEmailAndUnwrapsData", () => {
  it("wrapper tipado ⇒ POST /admin/writes/invites {email}, devolve {userId,state}", async () => {
    fetchMock.mockResolvedValue(json({ version: "v1", data: { userId: USER, state: "existing" } }))
    const result = await inviteUserInternalHttp(EMAIL)
    expect(result).toEqual({ userId: USER, state: "existing" })
    const [path, init] = lastCall()
    expect(path.endsWith("/admin/writes/invites")).toBe(true)
    expect(init.method).toBe("POST")
    expect(JSON.parse(String(init.body))).toEqual({ email: EMAIL })
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer access-1")
  })

  it("rota nomeada admin_invite_user segue o mesmo fio", async () => {
    fetchMock.mockResolvedValue(json({ version: "v1", data: { userId: USER, state: "invited" } }))
    const result = await writeInternalHttp("admin_invite_user", { email: EMAIL })
    expect(result).toEqual({ userId: USER, state: "invited" })
    expect(lastCall()[1].method).toBe("POST")
  })
})

describe("whenDeleteInvitedUserIsCalled_thenHttpV1DeleteOnInvitesPathWithoutBody", () => {
  it("wrapper tipado ⇒ DELETE /admin/writes/invites/:userId sem corpo, devolve {ok:true}", async () => {
    fetchMock.mockResolvedValue(json({ version: "v1", data: { ok: true } }))
    const result = await deleteInvitedUserInternalHttp(USER)
    expect(result).toEqual({ ok: true })
    const [path, init] = lastCall()
    expect(path.endsWith(`/admin/writes/invites/${USER}`)).toBe(true)
    expect(init.method).toBe("DELETE")
    expect(init.body).toBeUndefined()
  })

  it("rota nomeada admin_delete_invited_user aceita p_target (fachada da página)", async () => {
    fetchMock.mockResolvedValue(json({ version: "v1", data: { ok: true } }))
    const result = await writeInternalHttp("admin_delete_invited_user", { p_target: USER })
    expect(result).toEqual({ ok: true })
    const [path, init] = lastCall()
    expect(path.endsWith(`/admin/writes/invites/${USER}`)).toBe(true)
    expect(init.method).toBe("DELETE")
  })
})

describe("whenArgsViolateInviteContract_thenNamedErrorBeforeNetwork", () => {
  it("campo de dono no convite ⇒ 400 nomeando, sem fetch", async () => {
    const failure = await writeInternalHttp("admin_invite_user", { email: EMAIL, userId: USER }).catch((e: unknown) => e)
    expect(failure).toBeInstanceOf(InternalAdminWriteError)
    expect(failure).toMatchObject({ code: "admin-write-invalid-request", status: 400, field: "userId" })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("e-mail inválido ⇒ 400 campo email, sem fetch", async () => {
    const failure = await inviteUserInternalHttp("sem-arroba").catch((e: unknown) => e)
    expect(failure).toMatchObject({ code: "admin-write-invalid-request", status: 400, field: "email" })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("alvo inválido ou campo extra na exclusão ⇒ 400 nomeando, sem fetch", async () => {
    const bad = await deleteInvitedUserInternalHttp("nao-uuid").catch((e: unknown) => e)
    expect(bad).toMatchObject({ code: "admin-write-invalid-request", status: 400, field: "userId" })
    const extra = await writeInternalHttp("admin_delete_invited_user", { p_target: USER, p_actor: USER }).catch((e: unknown) => e)
    expect(extra).toMatchObject({ code: "admin-write-invalid-request", status: 400, field: "p_actor" })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe("whenInviteServerFails_thenNamedErrorWithRetryAfterAndNoRawBody", () => {
  it("429 invite-rate-limited ⇒ código nomeado + Retry-After propagado, sem eco do e-mail", async () => {
    fetchMock.mockResolvedValue(
      json({ version: "v1", error: "invite-rate-limited" }, 429, { "Retry-After": "42" }),
    )
    const failure = await inviteUserInternalHttp(EMAIL).catch((e: unknown) => e)
    expect(failure).toBeInstanceOf(InternalAdminWriteError)
    expect(failure).toMatchObject({ code: "invite-rate-limited", status: 429, retryAfterSeconds: 42 })
    expect((failure as Error).message).toBe("invite-rate-limited")
    expect((failure as Error).message).not.toContain(EMAIL)
  })

  it.each([
    { status: 502, code: "admin-invite-failed" },
    { status: 500, code: "admin-invite-failed" },
    { status: 403, code: "operator-not-admin" },
    { status: 403, code: "operator-mfa-required" },
    { status: 401, code: "operator-unauthenticated" },
    { status: 400, code: "admin-invite-invalid-request" },
  ])("convite HTTP $status $code ⇒ erro nomeado sem corpo cru", async ({ status, code }) => {
    fetchMock.mockResolvedValue(json({ version: "v1", error: code, field: "email" }, status))
    const failure = await inviteUserInternalHttp(EMAIL).catch((e: unknown) => e)
    expect(failure).toBeInstanceOf(InternalAdminWriteError)
    expect(failure).toMatchObject({ code, status })
    expect((failure as Error).message).toBe(code)
  })

  it.each([
    { status: 409, code: "invite-not-pending" },
    { status: 500, code: "admin-invite-failed" },
    { status: 403, code: "operator-not-admin" },
    { status: 401, code: "operator-unauthenticated" },
  ])("exclusão HTTP $status $code ⇒ erro nomeado sem corpo cru", async ({ status, code }) => {
    fetchMock.mockResolvedValue(json({ version: "v1", error: code }, status))
    const failure = await deleteInvitedUserInternalHttp(USER).catch((e: unknown) => e)
    expect(failure).toBeInstanceOf(InternalAdminWriteError)
    expect(failure).toMatchObject({ code, status })
    expect((failure as Error).message).toBe(code)
  })
})
