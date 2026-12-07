import { describe, expect, it } from "vitest"

import {
  readAalFromAccessToken,
  readContextFromAccessToken,
  readSessionIdFromAccessToken,
  readSubFromAccessToken,
} from "./internal-token"

function token(payload: Record<string, unknown>): string {
  const encode = (value: unknown) =>
    btoa(JSON.stringify(value)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
  return `${encode({ alg: "ES256" })}.${encode(payload)}.sig`
}

describe("whenAccessTokenIsDecoded_thenOnlyCacheKeysAreRead", () => {
  it("lê aal, sub, context e session_id", () => {
    const jwt = token({
      sub: "u-1",
      context: "control-plane",
      aal: "aal2",
      session_id: "session-9",
    })
    expect(readAalFromAccessToken(jwt)).toBe("aal2")
    expect(readSubFromAccessToken(jwt)).toBe("u-1")
    expect(readContextFromAccessToken(jwt)).toBe("control-plane")
    expect(readSessionIdFromAccessToken(jwt)).toBe("session-9")
  })
})

describe("whenAalClaimIsAbsent_thenMfaIsTheAuthority", () => {
  it("mfa=true ⇒ aal2; mfa=false ⇒ aal1", () => {
    expect(readAalFromAccessToken(token({ mfa: true }))).toBe("aal2")
    expect(readAalFromAccessToken(token({ mfa: false }))).toBe("aal1")
  })

  it("aal explícito vence e valor inválido cai em null", () => {
    expect(readAalFromAccessToken(token({ aal: "aal1", mfa: true }))).toBe("aal1")
    expect(readAalFromAccessToken(token({ aal: "nope", mfa: "true" }))).toBeNull()
  })
})

describe("whenTokenIsMalformed_thenEverythingIsNull", () => {
  it("não lança e não inventa claim", () => {
    for (const bad of ["", "not-a-jwt", "a.b", "a.%%%.c"]) {
      expect(readAalFromAccessToken(bad)).toBeNull()
      expect(readSubFromAccessToken(bad)).toBeNull()
      expect(readContextFromAccessToken(bad)).toBeNull()
      expect(readSessionIdFromAccessToken(bad)).toBeNull()
    }
  })
})
