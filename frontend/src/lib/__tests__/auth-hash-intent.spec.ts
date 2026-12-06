import { describe, it, expect } from "vitest"

import {
  authHashDestination,
  readAuthHashIntent,
  readAuthIntentFromLocation,
  sanitizeIntentReturnTo,
} from "@/lib/auth-hash-intent"

describe("readAuthHashIntent — token opaco, sem sessão no cliente", () => {
  it("rotas do router e hashes vazios não têm intenção", () => {
    expect(readAuthHashIntent("#/definir-senha?origem=convite")).toEqual({ kind: "none" })
    expect(readAuthHashIntent("#/")).toEqual({ kind: "none" })
    expect(readAuthHashIntent("")).toEqual({ kind: "none" })
    expect(readAuthHashIntent("#foo=bar")).toEqual({ kind: "none" })
  })

  it("classifica token de convite e de recuperação sem access/refresh", () => {
    expect(readAuthHashIntent("#token=opaco&type=invite")).toEqual({
      kind: "token",
      flow: "invite",
      token: "opaco",
    })
    expect(readAuthHashIntent("#token=opaco&origem=recuperacao")).toMatchObject({
      kind: "token",
      flow: "recovery",
    })
  })

  it("link relativo da borda é classificado pela search", () => {
    expect(readAuthIntentFromLocation("", "?origem=recuperacao&token=opaco")).toEqual({
      kind: "token",
      flow: "recovery",
      token: "opaco",
    })
    expect(readAuthIntentFromLocation("#/definir-senha", "?token=a%2Bb")).toMatchObject({
      token: "a+b",
    })
  })

  it("hash de sessão legada cai em invalido — nunca vira sessão no cliente", () => {
    expect(readAuthHashIntent("#access_token=at&refresh_token=rt&type=invite")).toEqual({
      kind: "error",
      reason: "invalido",
      errorCode: null,
    })
  })

  it("erros nomeados preservam expirado/consumido/invalido", () => {
    expect(readAuthHashIntent("#error=access_denied&error_code=otp_expired")).toMatchObject({ reason: "expirado" })
    expect(readAuthHashIntent("#error=access_denied&error_code=intent-expired")).toMatchObject({ reason: "expirado" })
    expect(readAuthHashIntent("#error=access_denied&error_code=intent-used")).toMatchObject({ reason: "consumido" })
    expect(readAuthHashIntent("#error=access_denied&error_code=other")).toMatchObject({ reason: "invalido" })
  })
})

describe("authHashDestination", () => {
  it("convite preserva retorno saneado; recuperação nunca leva retorno", () => {
    expect(authHashDestination({ kind: "token", flow: "invite", token: "t" })).toBe("/definir-senha?origem=convite")
    expect(authHashDestination({ kind: "token", flow: "invite", token: "t" }, "/internal/tenants")).toBe(
      "/definir-senha?origem=convite&retorno=%2Finternal%2Ftenants",
    )
    expect(authHashDestination({ kind: "token", flow: "recovery", token: "t" }, "/internal")).toBe(
      "/definir-senha?origem=recuperacao",
    )
  })

  it("erro cai em link-expirado com motivo", () => {
    expect(
      authHashDestination({ kind: "error", reason: "consumido", errorCode: "intent-used" }),
    ).toBe("/link-expirado?motivo=consumido")
  })

  it("sem intenção não reescreve URL", () => {
    expect(authHashDestination({ kind: "none" })).toBeNull()
  })
})

describe("sanitizeIntentReturnTo", () => {
  it("aceita apenas caminho relativo de um segmento", () => {
    expect(sanitizeIntentReturnTo("/internal")).toBe("/internal")
    expect(sanitizeIntentReturnTo("//evil.com")).toBeNull()
    expect(sanitizeIntentReturnTo("https://evil.com")).toBeNull()
    expect(sanitizeIntentReturnTo("/a b")).toBeNull()
    expect(sanitizeIntentReturnTo(null)).toBeNull()
  })
})
