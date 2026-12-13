// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * Regressão do H3 (P0) + cutover RF-11: nem leituras nem escritas passam mais
 * pelo método legado do cliente — ambos os caminhos vão via HTTP v1. O fake
 * abaixo só funciona se o `this` estiver ligado ao objeto; a prova atual é que
 * ele **nunca** é invocado.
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

  it("escrita vai via HTTP v1 e nunca toca o método legado", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ version: "v1", data: true }), {
        status: 200, headers: { "Content-Type": "application/json" },
      }),
    )
    vi.stubGlobal("fetch", fetchMock)
    try {
      const target = "22222222-2222-4222-8222-222222222222"
      await expect(
        writeInternalRpc("admin_cancel_invite", { p_target: target }),
      ).resolves.toBe(true)
      const [path, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
      expect(path.endsWith("/admin/writes/invite-cancellations")).toBe(true)
      expect(JSON.parse(String(init.body))).toEqual({ targetUserId: target })
      expect(restRpc).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
