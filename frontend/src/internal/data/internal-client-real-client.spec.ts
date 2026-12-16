// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

/**
 * Prova com o cliente **real** (sem rede): leituras (RF-10) e escritas (RF-11)
 * vão via HTTP v1. O caminho legado foi removido, não corrigido.
 */
import { readInternalRpc, writeInternalRpc } from "./internal-client"
import {
  configureOperatorRuntime,
  useInternalOperator,
} from "@/internal/guard/use-internal-operator"

beforeEach(() => {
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
  vi.unstubAllGlobals()
})

describe("whenRealClientIsUsed_thenRpcRunsWithoutTypeError", () => {
  it("leitura resolve via HTTP v1", async () => {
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
    await expect(readInternalRpc("admin_mrr_summary")).resolves.toEqual(data)
  })

  it("escrita no cliente real resolve via HTTP v1", async () => {
    const target = "22222222-2222-4222-8222-222222222222"
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ version: "v1", data: true }), {
        status: 200, headers: { "Content-Type": "application/json" },
      }),
    )
    vi.stubGlobal("fetch", fetchMock)
    await expect(
      writeInternalRpc("admin_cancel_invite", { p_target: target }),
    ).resolves.toBe(true)
  })
})
