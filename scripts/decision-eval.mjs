// DL-08 — scorecard local do eval da camada de decisão (ADR-001 I13).
// Lê rótulos humanos de um JSONL (id, split, reason_code, agent, skill,
// expected_route, observed_route); não gera rótulos, não chama rede e não
// escreve fora do --out. `expected_route` é a verdade humana; `observed_route`
// é a decisão observada na fixture/telemetria local.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_OUT = "harness/decision-layer-eval.json";
const THRESHOLDS = Object.freeze({ minimumLabels: 50, minimumAutoPrecision: 0.95 });
const ROUTES = new Set(["auto", "review", "human"]);
const SPLITS = new Set(["train", "held-out"]);
const DIMENSIONS = [
  ["byReasonCode", "reason_code"],
  ["byAgent", "agent"],
  ["bySkill", "skill"],
];

function textField(row, field, lineNo) {
  const value = row[field];
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`rótulo ${lineNo}: campo "${field}" ausente ou inválido`);
  }
  return value;
}

export function readLabels(filePath) {
  const source = fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, "");
  const rows = [];
  const ids = new Set();

  source.split(/\r?\n/).forEach((line, index) => {
    if (line.trim() === "") return;
    const lineNo = index + 1;
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      throw new Error(`rótulo ${lineNo}: JSON inválido`);
    }
    if (row === null || typeof row !== "object" || Array.isArray(row)) {
      throw new Error(`rótulo ${lineNo}: objeto esperado`);
    }

    const id = textField(row, "id", lineNo);
    if (ids.has(id)) throw new Error(`rótulo ${lineNo}: id duplicado "${id}"`);
    ids.add(id);

    const split = textField(row, "split", lineNo);
    const expectedRoute = textField(row, "expected_route", lineNo);
    const observedRoute = textField(row, "observed_route", lineNo);
    if (!SPLITS.has(split)) throw new Error(`rótulo ${lineNo}: split inválido "${split}"`);
    if (!ROUTES.has(expectedRoute)) {
      throw new Error(`rótulo ${lineNo}: expected_route inválido "${expectedRoute}"`);
    }
    if (!ROUTES.has(observedRoute)) {
      throw new Error(`rótulo ${lineNo}: observed_route inválido "${observedRoute}"`);
    }

    rows.push({
      id,
      split,
      reason_code: textField(row, "reason_code", lineNo),
      agent: textField(row, "agent", lineNo),
      skill: textField(row, "skill", lineNo),
      expected_route: expectedRoute,
      observed_route: observedRoute,
    });
  });

  return rows;
}

export function summarize(rows) {
  const summary = {
    total: rows.length,
    correct: 0,
    accuracy: rows.length > 0 ? 0 : null,
    autoPrecision: null,
    auto: { truePositive: 0, falsePositive: 0, falseNegative: 0, trueNegative: 0 },
    byReasonCode: {},
    byAgent: {},
    bySkill: {},
  };
  const autoByBucket = new Map();

  for (const row of rows) {
    const correct = row.expected_route === row.observed_route;
    if (correct) summary.correct += 1;

    if (row.observed_route === "auto") {
      if (correct) summary.auto.truePositive += 1;
      else summary.auto.falsePositive += 1;
    } else if (row.expected_route === "auto") {
      summary.auto.falseNegative += 1;
    } else {
      summary.auto.trueNegative += 1;
    }

    for (const [key, field] of DIMENSIONS) {
      const value = row[field];
      const bucket = (summary[key][value] ??= { count: 0, correct: 0, accuracy: 0, autoPrecision: null });
      bucket.count += 1;
      if (correct) bucket.correct += 1;
      if (row.observed_route === "auto") {
        const bucketKey = `${key}\u0000${value}`;
        const counts = autoByBucket.get(bucketKey) ?? { predicted: 0, hits: 0 };
        counts.predicted += 1;
        if (correct) counts.hits += 1;
        autoByBucket.set(bucketKey, counts);
      }
    }
  }

  if (rows.length > 0) summary.accuracy = summary.correct / rows.length;
  const predictedAuto = summary.auto.truePositive + summary.auto.falsePositive;
  if (predictedAuto > 0) summary.autoPrecision = summary.auto.truePositive / predictedAuto;

  for (const [key] of DIMENSIONS) {
    for (const [value, bucket] of Object.entries(summary[key])) {
      bucket.accuracy = bucket.correct / bucket.count;
      const counts = autoByBucket.get(`${key}\u0000${value}`);
      if (counts && counts.predicted > 0) bucket.autoPrecision = counts.hits / counts.predicted;
    }
  }

  return summary;
}

export function evaluateLabels(rows, options = {}) {
  const minimumLabels = options.minimumLabels ?? THRESHOLDS.minimumLabels;
  const minimumAutoPrecision = options.minimumAutoPrecision ?? THRESHOLDS.minimumAutoPrecision;
  const heldOutRows = rows.filter((row) => row.split === "held-out");
  const trainRows = rows.filter((row) => row.split === "train");
  const heldOut = summarize(heldOutRows);
  const blockers = [];

  if (rows.length < minimumLabels) blockers.push("insufficient-labels");
  if (heldOutRows.length === 0 || trainRows.length === 0) blockers.push("missing-held-out");
  if (heldOutRows.length === 0) blockers.push("no-auto-predictions");
  else if (heldOut.autoPrecision === null) blockers.push("no-auto-predictions");
  else if (heldOut.autoPrecision < minimumAutoPrecision) {
    blockers.push("held-out-auto-precision-below-threshold");
  }
  const activeAllowed = blockers.length === 0;

  return {
    version: 1,
    status: activeAllowed ? "pass" : "fail",
    thresholds: { minimumLabels, minimumAutoPrecision },
    labels: rows.length,
    split: { train: trainRows.length, heldOut: heldOutRows.length },
    metrics: summarize(rows),
    heldOut,
    activeAllowed,
    blockers,
  };
}

export function runEval({ labelsPath, outPath = DEFAULT_OUT, options = {}, root = process.cwd() }) {
  if (!labelsPath) throw new Error("--labels é obrigatório (JSONL de rótulos humanos)");
  const report = evaluateLabels(readLabels(path.resolve(root, labelsPath)), options);
  const target = path.resolve(root, outPath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, `${JSON.stringify(report, null, 2)}\n`);
  return report;
}

export function parseArgs(argv) {
  let labelsPath;
  let outPath = DEFAULT_OUT;
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag !== "--labels" && flag !== "--out") throw new Error(`flag desconhecida: ${flag}`);
    const value = argv[i + 1];
    if (!value || value.startsWith("--")) throw new Error(`${flag} exige um caminho`);
    if (flag === "--labels") labelsPath = value;
    else outPath = value;
    i += 1;
  }
  if (!labelsPath) throw new Error("--labels é obrigatório (JSONL de rótulos humanos)");
  return { labelsPath, outPath };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const report = runEval(parseArgs(process.argv.slice(2)));
    fs.writeSync(process.stdout.fd, `${JSON.stringify({ activeAllowed: report.activeAllowed, blockers: report.blockers })}\n`);
    if (!report.activeAllowed) {
      fs.writeSync(process.stderr.fd, `decision-eval: ${report.blockers.join(", ")}\n`);
      process.exitCode = 1;
    }
  } catch (error) {
    fs.writeSync(process.stderr.fd, `decision-eval: ${error.message}\n`);
    process.exitCode = 1;
  }
}
