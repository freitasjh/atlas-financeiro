import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { accessSync, constants, statSync } from "node:fs";
import { delimiter, resolve } from "node:path";
import { POLICY_VERSION, ROUTES, safeToken } from "./decision-policy.mjs";

const PATH_KEYS = ["demand_id", "agent_hint", "skill_hint", "phase_hint"];
export const LAYA_EXECUTABLE = "laya-local";

// Mesma regra do doctor: procurar no PATH por um arquivo executável, sem invocá-lo.
export function resolveLayaExecutable(pathEnv = process.env.PATH) {
  for (const dir of (pathEnv ?? "").split(delimiter)) {
    if (!dir) continue;
    const candidate = resolve(dir, LAYA_EXECUTABLE);
    try {
      if (statSync(candidate).isFile()) {
        accessSync(candidate, constants.X_OK);
        return candidate;
      }
    } catch {
      // diretório sem provider: continua procurando
    }
  }
  return null;
}

export function buildLayaPayload(input = {}) {
  const source = typeof input === "object" && input !== null ? input : {};
  const payload = {};
  for (const key of PATH_KEYS) payload[key] = safeToken(source[key]);
  payload.policy_version = safeToken(source.policy_version ?? POLICY_VERSION, POLICY_VERSION);
  payload.reason_codes = (Array.isArray(source.reason_codes) ? source.reason_codes : [])
    .slice(0, 8)
    .map((code) => safeToken(code, ""))
    .filter(Boolean);
  return payload;
}

export function hashDecisionPayload(payload) {
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

function defaultRunner(payload, {
  timeoutMs,
  executable,
  pathEnv = process.env.PATH,
  spawn = spawnSync,
}) {
  const command = executable ?? resolveLayaExecutable(pathEnv);
  if (!command) throw Object.assign(new Error("runtime laya-local ausente"), { code: "decision-unavailable" });
  const result = spawn(command, [], {
    input: JSON.stringify(payload),
    encoding: "utf8",
    timeout: timeoutMs,
    maxBuffer: 64 * 1024,
    env: { PATH: pathEnv ?? "" },
  });
  if (result.error) {
    throw Object.assign(result.error, {
      code: result.error.killed ? "decision-timeout" : "decision-unavailable",
    });
  }
  if (result.status !== 0) throw Object.assign(new Error("provider local indisponivel"), { code: "decision-unavailable" });
  try {
    return JSON.parse(result.stdout);
  } catch {
    throw Object.assign(new Error("resposta invalida do provider"), { code: "decision-unavailable" });
  }
}

function isTypedDecision(value) {
  return typeof value === "object" && value !== null
    && ROUTES.includes(value.route)
    && typeof value.abstain === "boolean"
    && typeof value.unbound === "boolean"
    && Array.isArray(value.prediction_set)
    && value.prediction_set.every((item) => typeof item === "string")
    && Array.isArray(value.reason_codes)
    && typeof value.agent === "string"
    && typeof value.skill === "string"
    && typeof value.phase === "string"
    && typeof value.policy_version === "string";
}

export async function predictLaya(input = {}, {
  runner = defaultRunner,
  timeoutMs = 1500,
  policyVersion = POLICY_VERSION,
  executable = null,
  pathEnv = process.env.PATH,
  spawn = spawnSync,
} = {}) {
  const source = typeof input === "object" && input !== null ? input : {};
  const payload = buildLayaPayload({ ...source, policy_version: source.policy_version ?? policyVersion });
  try {
    const decision = await runner(payload, { timeoutMs, executable, pathEnv, spawn });
    return isTypedDecision(decision) ? { decision } : { errorCode: "decision-error" };
  } catch (error) {
    if (error?.code === "decision-timeout" || error?.killed === true) return { errorCode: "decision-timeout" };
    return { errorCode: "decision-error" };
  }
}
