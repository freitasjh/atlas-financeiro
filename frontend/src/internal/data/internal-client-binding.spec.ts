// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * Regressão do H3 (P0): `writeInternalRpc` deve invocar `.rpc` **no objeto**
 * do cliente. Destacar o método (`const rpc = client.rpc`) perde o `this` e
 * lança `TypeError` antes de qualquer fetch.
 *
 * O cliente fake abaixo só funciona se o `this` estiver ligado ao objeto.
 * Leituras (RF-10) não passam mais pelo `.rpc`: vão via HTTP v1.
 */
const { restRpc, getSession } = vi.hoisted(() => ({ restRpc: vi.fn(), getSession: vi.fn() }))

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: { getSession },
    rest: { rpc: restRpc },
    rpc(
      this: { rest: { rpc: typeof restRpc } },
      name: string,
      args?: Record<string, unknown>,
    ) {
      return this.rest.rpc(name, args)
    },
  },
}))

import { readInternalRpc, writeInternalRpc } from "./internal-client"
import {
  configureOperatorRuntime,
  useInternalOperator,
} from "@/internal/guard/use-internal-operator"

describe("whenRpcIsInvoked_thenThisStaysBoundToTheClientObject", () => {
  beforeEach(() => {
    restRpc.mockReset()
    getSession.mockResolvedValue({ data: { session: { access_token: "legacy" } } })
    useInternalOperator.getState().reset()
    configureOperatorRuntime({
      sessionKey: async () => ({ userId: "u-1", aalKey: "aal2" }),
      verify: async () => ({
        status: 200,
        body: { id: "u-1", role: "super_admin", mfa: true, aal: "aal2" },
        failure: null,
      }),
    })
  })

  it("leitura vai via HTTP v1 e nunca toca o .rpc legado", async () => {
    const data = {
      competencia: "2026-01-01", mrr_cents: 1000, active_count: 1,
      past_due_count: 0, overdue_cents: 0, overdue_count: 0,
    }
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ version: "v1", data }), {
        status: 200, headers: { "Content-Type": "application/json" },
      }),
    )
    vi.stubGlobal("fetch", fetchMock)
    try {
      await expect(readInternalRpc("admin_mrr_summary")).resolves.toEqual(data)
      const [path] = fetchMock.mock.calls[0] as unknown as [string]
      expect(path.endsWith("/admin/reads/mrr-summary")).toBe(true)
      expect(restRpc).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("escrita executa .rpc sem perder o this", async () => {
    restRpc.mockResolvedValue({ data: true, error: null })

    await expect(
      writeInternalRpc("admin_cancel_invite", { p_invite: "i-1" }),
    ).resolves.toBe(true)
    expect(restRpc).toHaveBeenCalledWith("admin_cancel_invite", { p_invite: "i-1" })
  })
})
