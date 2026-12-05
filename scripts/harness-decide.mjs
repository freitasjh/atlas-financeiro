import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readBaselineGreen, readDecisionLayer, readEvalAllowed, resolveEffectiveMode } from "./lib/decision-config.mjs";
import { POLICY_VERSION, applyDecisionPolicy } from "./lib/decision-policy.mjs";
import { predictLaya, resolveLayaExecutable } from "./lib/laya-provider.mjs";
import { buildDecisionEvent, persistDecisionTelemetry } from "./lib/decision-telemetry.mjs";

const HERE_FILE = fileURLToPath(import.meta.url);
const HERE = dirname(HERE_FILE);
export const DEFAULT_ROOT_DIR = resolve(HERE, "..");
export const DEFAULT_CONFIG_PATH = resolve(DEFAULT_ROOT_DIR, "harness.config.json");
export const DEFAULT_TELEMETRY_PATH = resolve(DEFAULT_ROOT_DIR, ".codex", "harness-telemetry.jsonl");

export function parseArgs(argv = []) {
  const options = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--config" || argv[i] === "--telemetry") {
      options[argv[i].slice(2)] = argv[i + 1];
      i += 1;
    }
  }
  return options;
}

export async function decide(
  input,
  {
    configPath = DEFAULT_CONFIG_PATH,
    telemetryPath = DEFAULT_TELEMETRY_PATH,
    rootDir = DEFAULT_ROOT_DIR,
    pathEnv = process.env.PATH,
    predict = predictLaya,
    inputText = null,
  } = {},
) {
  let request = input;
  if (inputText !== null) {
    try {
      request = JSON.parse(inputText);
    } catch {
      request = null;
    }
  }
  if (typeof request !== "object" || request === null || Array.isArray(request)) request = null;

  let layer;
  try {
    layer = readDecisionLayer(configPath);
  } catch {
    return applyDecisionPolicy({ mode: "off", errorCode: "decision-error" });
  }

  const requestVersion = typeof request?.policy_version === "string"
    ? request.policy_version
    : layer.policyVersion;
  // I5/I13: pré-condições vêm só de evidência local; flags no request são ignoradas.
  const executable = layer.mode === "off" ? null : resolveLayaExecutable(pathEnv);
  const prerequisites = layer.mode === "off" ? {} : {
    evalPassed: readEvalAllowed(rootDir, layer.evalReport),
    runtimeAvailable: executable !== null,
    policyVersionMatch: requestVersion === layer.policyVersion,
    baselineGreen: readBaselineGreen(rootDir),
  };

  let result;
  if (request === null) {
    result = applyDecisionPolicy({
      mode: layer.mode,
      expectedPolicyVersion: layer.policyVersion,
      errorCode: "decision-input-invalid",
    });
  } else if (layer.mode === "off") {
    result = applyDecisionPolicy({
      mode: "off",
      expectedPolicyVersion: layer.policyVersion,
      errorCode: "decision-off",
    });
  } else {
    const effective = resolveEffectiveMode(layer, prerequisites);
    let providerResult;
    try {
      providerResult = await predict(request, {
        timeoutMs: layer.timeoutMs,
        policyVersion: layer.policyVersion,
        executable,
      });
    } catch {
      providerResult = { errorCode: "decision-error" };
    }
    result = applyDecisionPolicy({
      decision: providerResult?.decision ?? {},
      errorCode: providerResult?.errorCode ?? null,
      mode: effective.mode,
      expectedPolicyVersion: layer.policyVersion,
      requestPolicyVersion: requestVersion,
      gateDenied: request.gateDenied === true,
      previousRoute: request.previous_route,
      reasonCodes: effective.reasonCodes,
      degraded: effective.mode === "shadow" && layer.mode === "active",
    });
  }

  if (layer.mode !== "off") persistDecisionTelemetry(buildDecisionEvent(request, result), telemetryPath);
  return result;
}

export async function main({
  argv = process.argv.slice(2),
  stdin = process.stdin,
  stdout = process.stdout,
} = {}) {
  const options = parseArgs(argv);
  let text = "";
  for await (const chunk of stdin) text += chunk;
  const configPath = options.config ?? DEFAULT_CONFIG_PATH;
  const rootDir = options.config ? dirname(resolve(configPath)) : DEFAULT_ROOT_DIR;
  const result = await decide(undefined, {
    configPath,
    rootDir,
    telemetryPath: options.telemetry ?? DEFAULT_TELEMETRY_PATH,
    inputText: text,
  });
  stdout.write(`${JSON.stringify(result)}\n`);
  return result;
}

if (process.argv[1] && resolve(process.argv[1]) === HERE_FILE) {
  main().catch(() => {
    process.stdout.write(`${JSON.stringify(applyDecisionPolicy({
      mode: "off",
      expectedPolicyVersion: POLICY_VERSION,
      errorCode: "decision-error",
    }))}\n`);
  });
}
