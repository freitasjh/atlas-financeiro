// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

/**
 * Prova com o cliente **real** (sem rede): leituras (RF-10) e escritas (RF-11)
 * vão via HTTP v1 e nunca tocam o método legado — o regresso do H3 foi
 * resolvido por remoção do caminho, não por correção de ligação.
 */
import { supabase } from "@/lib/supabase"
import { readInternalRpc, writeInternalRpc } from "./internal-client"
import {
  configureOperatorRuntime,
  useInternalOperator,
} from "@/internal/guard/use-internal-operator"

let spy: ReturnType<typeof vi.spyOn> | null = null
let sessionSpy: ReturnType<typeof vi.spyOn> | null = null

beforeEach(() => {
  // Sessão legada presente: o caminho de RPC admin existe (dívida fora da fatia).
  sessionSpy = vi
    .spyOn(supabase.auth, "getSession")
    .mockResolvedValue({ data: { session: { access_token: "legacy" } } } as never)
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

afterEach(() => {
  spy?.mockRestore()
  spy = null
  sessionSpy?.mockRestore()
  sessionSpy = null
})

describe("whenRealClientIsUsed_thenRpcRunsWithoutTypeError", () => {
  it("leitura resolve via HTTP v1 sem tocar o cliente legado", async () => {
    spy = vi.spyOn(supabase, "rpc")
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
      expect(spy).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("escrita no cliente real resolve via HTTP v1 sem tocar o legado", async () => {
    spy = vi.spyOn(supabase, "rpc")
    const target = "22222222-2222-4222-8222-222222222222"
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ version: "v1", data: true }), {
        status: 200, headers: { "Content-Type": "application/json" },
      }),
    )
    vi.stubGlobal("fetch", fetchMock)
    try {
      await expect(
        writeInternalRpc("admin_cancel_invite", { p_target: target }),
      ).resolves.toBe(true)
      expect(spy).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
