// Adaptador comum: invoca o comando local e devolve exatamente o JSON que ele emitiu.
// Falha de transporte nunca vira null (I5): o builder canônico do núcleo a normaliza.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { applyDecisionPolicy } from "../../../scripts/lib/decision-policy.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const COMMAND = path.join(ROOT, "scripts", "harness-decide.mjs");

const failure = () => applyDecisionPolicy({ mode: "off", errorCode: "decision-error" });

function hostRoot(source, deps) {
  for (const candidate of [deps.cwd, source.projectDir, source.cwd, source.root, process.cwd()]) {
    if (typeof candidate === "string" && candidate.trim()) return path.resolve(candidate);
  }
  return ROOT;
}

function isCanonical(value) {
  return value && typeof value === "object" && !Array.isArray(value)
    && typeof value.route === "string" && Array.isArray(value.reason_codes);
}

export function runDecision(payload, deps = {}) {
  const source = payload && typeof payload === "object" && !Array.isArray(payload) ? payload : {};
  const root = hostRoot(source, deps);
  const configPath = deps.configPath ?? path.join(root, "harness.config.json");
  const telemetryPath = deps.telemetryPath ?? path.join(root, ".codex", "harness-telemetry.jsonl");
  if (!existsSync(configPath)) return failure();

  const env = deps.env ?? (source.env && typeof source.env === "object" ? source.env : process.env);
  const args = [deps.command ?? COMMAND, "--config", configPath, "--telemetry", telemetryPath];
  const result = spawnSync(process.execPath, args, {
    cwd: root,
    input: JSON.stringify(source),
    encoding: "utf8",
    env,
  });
  if (result.error || result.status !== 0) return failure();
  try {
    const value = JSON.parse(result.stdout);
    return isCanonical(value) ? value : failure();
  } catch {
    return failure();
  }
}
