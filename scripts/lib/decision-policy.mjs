export const POLICY_VERSION = "decision-v1";
export const ROUTES = Object.freeze(["auto", "review", "human"]);

const ERROR_CODES = new Set([
  "decision-off",
  "decision-input-invalid",
  "decision-timeout",
  "decision-error",
]);

export function safeToken(value, fallback = "unknown") {
  if (typeof value !== "string") return fallback;
  const text = value.trim();
  if (!text || /[\/\\\r\n\t]/.test(text) || /^[A-Za-z]:/.test(text)) return fallback;
  return text.replace(/[^\w.:\-]/g, "_").slice(0, 80);
}

export function safeReasonCode(value) {
  if (typeof value !== "string") return null;
  const code = value.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64);
  return /^[a-z][a-z0-9-]*$/.test(code) ? code : null;
}

function addReason(reasons, code) {
  const safe = safeReasonCode(code);
  if (safe && !reasons.includes(safe)) reasons.push(safe);
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function escalateRoute(previous, current) {
  if (!ROUTES.includes(previous)) return current;
  return ROUTES.indexOf(previous) > ROUTES.indexOf(current) ? previous : current;
}

export function applyDecisionPolicy({
  decision = {},
  mode = "active",
  expectedPolicyVersion = POLICY_VERSION,
  requestPolicyVersion = expectedPolicyVersion,
  errorCode = null,
  gateDenied = false,
  previousRoute = null,
  reasonCodes = [],
  degraded = false,
} = {}) {
  const source = typeof decision === "object" && decision !== null ? decision : {};
  const reasons = [];
  const shadow = mode !== "active" && mode !== "off";
  for (const code of [...asArray(reasonCodes), ...asArray(source.reason_codes)]) addReason(reasons, code);

  if (errorCode) addReason(reasons, ERROR_CODES.has(errorCode) ? errorCode : "decision-error");
  const policyMismatch = requestPolicyVersion !== expectedPolicyVersion
    || (Object.keys(source).length > 0 && typeof source.policy_version === "string"
      && source.policy_version !== expectedPolicyVersion);
  if (policyMismatch) addReason(reasons, "policy-mismatch");

  const abstain = source.abstain === true;
  const predictionSet = asArray(source.prediction_set).slice(0, 8).map((item) => safeToken(item));
  if (abstain) addReason(reasons, "decision-abstain");
  if (predictionSet.length > 1) addReason(reasons, "ambiguous-prediction-set");
  if (source.unbound === true) addReason(reasons, "unbound");
  if (degraded) addReason(reasons, "decision-degraded");
  if (gateDenied) addReason(reasons, "gate-denied");
  if (shadow) addReason(reasons, "decision-shadow");

  const unusableRoute = !ROUTES.includes(source.route);
  if (unusableRoute && !errorCode && !policyMismatch) addReason(reasons, "decision-invalid-route");
  const mustReview = Boolean(errorCode) || policyMismatch || gateDenied || abstain
    || predictionSet.length > 1 || unusableRoute || shadow;
  const route = escalateRoute(previousRoute, mustReview ? "review" : source.route);

  return {
    agent: safeToken(source.agent),
    skill: safeToken(source.skill),
    phase: safeToken(source.phase),
    route,
    abstain,
    prediction_set: predictionSet,
    unbound: source.unbound === true,
    reason_codes: reasons,
    policy_version: safeToken(expectedPolicyVersion, POLICY_VERSION),
    mode: mode === "active" || mode === "off" ? mode : "shadow",
  };
}
