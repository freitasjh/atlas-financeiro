import { appendFileSync, chmodSync, existsSync, mkdirSync, renameSync, statSync } from "node:fs";
import { dirname } from "node:path";
import { POLICY_VERSION, ROUTES, safeReasonCode, safeToken } from "./decision-policy.mjs";
import { buildLayaPayload, hashDecisionPayload } from "./laya-provider.mjs";

export const TELEMETRY_MAX_BYTES = 1024 * 1024;

export function buildDecisionEvent(input = {}, result = {}) {
  const source = typeof input === "object" && input !== null ? input : {};
  const decision = typeof result === "object" && result !== null ? result : {};
  const reasonCodes = (Array.isArray(decision.reason_codes) ? decision.reason_codes : [])
    .map(safeReasonCode)
    .filter(Boolean);
  return {
    event: "decision_route",
    correlationId: safeToken(source.correlationId),
    session: safeToken(source.session),
    agent: safeToken(decision.agent),
    skill: safeToken(decision.skill),
    phase: safeToken(decision.phase),
    mode: safeToken(decision.mode),
    policy_version: safeToken(decision.policy_version ?? POLICY_VERSION, POLICY_VERSION),
    route: ROUTES.includes(decision.route) ? decision.route : "review",
    abstain: decision.abstain === true,
    prediction_set_size: Array.isArray(decision.prediction_set) ? decision.prediction_set.length : 0,
    unbound: decision.unbound === true,
    reason_codes: reasonCodes,
    payload_hash: hashDecisionPayload(buildLayaPayload(source)),
  };
}

export function persistDecisionTelemetry(event, file) {
  try {
    mkdirSync(dirname(file), { recursive: true });
    if (existsSync(file) && statSync(file).size >= TELEMETRY_MAX_BYTES) renameSync(file, `${file}.1`);
    appendFileSync(file, `${JSON.stringify(event)}\n`, { mode: 0o600 });
    try { chmodSync(file, 0o600); } catch { /* melhor esforço */ }
  } catch {
    // Telemetria é best-effort: nunca muda a decisão.
  }
}
