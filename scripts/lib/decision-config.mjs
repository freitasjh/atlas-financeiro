import { readFileSync, realpathSync } from "node:fs";
import { resolve, sep } from "node:path";

export const MODES = Object.freeze(["off", "shadow", "active"]);

export const DEFAULT_DECISION_LAYER = Object.freeze({
  mode: "off",
  policyVersion: "decision-v1",
  provider: "laya-local",
  timeoutMs: 1500,
  evalReport: "harness/decision-layer-eval.json",
});

const PREREQUISITES = ["evalPassed", "runtimeAvailable", "policyVersionMatch", "baselineGreen"];

function readJsonInside(rootDir, relPath) {
  try {
    const root = realpathSync(resolve(rootDir));
    const file = resolve(root, relPath);
    if (file !== root && !file.startsWith(root + sep)) return null;
    const realFile = realpathSync(file);
    if (realFile !== root && !realFile.startsWith(root + sep)) return null;
    return JSON.parse(readFileSync(realFile, "utf8"));
  } catch {
    return null;
  }
}

export function readEvalAllowed(rootDir, relPath) {
  return readJsonInside(rootDir, relPath)?.activeAllowed === true;
}

export function readBaselineGreen(rootDir) {
  const state = readJsonInside(rootDir, "workflow-state.json");
  return state?.harness_status === "passed" && state?.code_review_status === "passed";
}

export function readDecisionLayer(configPath) {
  let config;
  try {
    config = JSON.parse(readFileSync(configPath, "utf8"));
  } catch {
    throw new Error("harness.config.json: não é JSON válido (decisionLayer)");
  }
  const raw = config?.decisionLayer ?? {};
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new Error("decisionLayer: objeto esperado");
  }
  const layer = { ...DEFAULT_DECISION_LAYER };
  if ("mode" in raw) {
    if (!MODES.includes(raw.mode)) throw new Error("decisionLayer.mode: use off, shadow ou active");
    layer.mode = raw.mode;
  }
  if ("policyVersion" in raw) {
    if (typeof raw.policyVersion !== "string" || !raw.policyVersion.trim()) {
      throw new Error("decisionLayer.policyVersion: texto obrigatorio");
    }
    layer.policyVersion = raw.policyVersion.trim();
  }
  if ("provider" in raw) {
    if (raw.provider !== "laya-local") throw new Error("decisionLayer.provider: use laya-local");
    layer.provider = raw.provider;
  }
  if ("timeoutMs" in raw) {
    if (!Number.isInteger(raw.timeoutMs) || raw.timeoutMs <= 0) {
      throw new Error("decisionLayer.timeoutMs: inteiro positivo obrigatorio");
    }
    layer.timeoutMs = raw.timeoutMs;
  }
  if ("evalReport" in raw) {
    if (typeof raw.evalReport !== "string" || /^\/|^[A-Za-z]:\//.test(raw.evalReport)) {
      throw new Error("decisionLayer.evalReport: caminho relativo obrigatorio");
    }
    layer.evalReport = raw.evalReport;
  }
  return layer;
}

export function resolveEffectiveMode(layer, prerequisites = {}) {
  const mode = layer?.mode ?? "off";
  if (!MODES.includes(mode)) throw new Error("decisionLayer.mode: use off, shadow ou active");
  if (mode !== "active") return { mode, reasonCodes: [] };
  const missing = PREREQUISITES.some((key) => prerequisites?.[key] !== true);
  return missing
    ? { mode: "shadow", reasonCodes: ["decision-degraded"] }
    : { mode: "active", reasonCodes: [] };
}
