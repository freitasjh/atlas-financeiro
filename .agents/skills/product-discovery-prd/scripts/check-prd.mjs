#!/usr/bin/env node
// Verifica somente presença e forma dos campos do PRD. Julgamento semântico é do modelo.
import fs from 'node:fs';

const args = process.argv.slice(2);
const usage = 'Uso: node scripts/check-prd.mjs <arquivo.md> [--expect-fail]\n\n--expect-fail  inverte o resultado esperado (para fixtures inválidos).';

if (args.includes('--help') || args.includes('-h')) {
  console.log(usage);
  process.exit(0);
}

const expectFail = args.includes('--expect-fail');
const file = args.find((arg) => !arg.startsWith('--'));
if (!file) {
  console.error(usage);
  process.exit(1);
}

let text;
try {
  text = fs.readFileSync(file, 'utf8');
} catch (error) {
  console.error(`Não foi possível ler ${file}: ${error.message}`);
  process.exit(1);
}

const checks = [];
const add = (id, ok, detail) => checks.push({ id, ok, detail });
const headings = [];

for (let i = 1; i <= 10; i += 1) {
  const match = text.match(new RegExp(`^## ${i}\\.`, 'm'));
  headings.push(match ? match.index : -1);
  add(`H${i}`, Boolean(match), `seção ${i} presente`);
}

add(
  'ordem',
  headings.every((index, i) => index >= 0 && (i === 0 || index > headings[i - 1])),
  'seções 1..10 em ordem',
);

const section = (number) => {
  const start = headings[number - 1];
  if (start < 0) return '';
  const end = number < 10 ? headings[number] : text.length;
  return text.slice(start, end);
};

const cells = (row) => row.split('|').slice(1, -1).map((cell) => cell.trim());
const rows = (sec) => sec.split('\n').filter((line) => line.startsWith('|'));
const dataRows = (sec, headerPattern) =>
  rows(sec).filter((line) => !headerPattern.test(line) && !/^\|[\s|:-]+\|$/.test(line));

const filled = (value) =>
  Boolean(value) && !/^\.{2,}$/.test(value) && !/^\{[^{}]*\}$/.test(value) && !/^TBD$/i.test(value);

const field = (name, sec) => {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = sec.match(new RegExp(`^-\\s*${escaped}:\\s*(.+)$`, 'm'));
  return match ? match[1].trim() : '';
};

const header = section(1);
const requiredFields = ['Status', 'Decisor', 'Aprovador', 'Data', 'Release alvo', 'Fontes'];
for (const name of requiredFields) {
  add(`cabecalho.${name}`, filled(field(name, header)), `${name} preenchido`);
}

const context = section(2);
for (const name of ['Métrica de sucesso', 'Sinal de rollback']) {
  add(`sucesso.${name}`, filled(field(name, context)), `${name} preenchido`);
}

add(
  'G5.fora-de-escopo',
  section(3).split('\n').some((line) => /^-\s+\S/.test(line)),
  'fora de escopo tem ao menos um item',
);

const evidence = section(4);
const evidenceRows = dataRows(evidence, /^\|\s*Oportunidade\s*\|/);
const evidenceHeader = rows(evidence).find((line) => /^\|\s*Oportunidade\s*\|/.test(line)) || '';
add(
  'G2.evidencia',
  /Fonte/.test(evidenceHeader) &&
    evidenceRows.length > 0 &&
    evidenceRows.every((row) => cells(row).length >= 4 && cells(row)[2] && /\d{4}-\d{2}-\d{2}/.test(row)),
  'oportunidade com fonte, data e sinal',
);

const assumptions = section(5);
const assumptionHeader = rows(assumptions).find((line) => /^\|\s*ID\s*\|/.test(line)) || '';
const assumptionRows = dataRows(assumptions, /^\|\s*ID\s*\|/);
add(
  'G3.premissas',
  ['Categoria', 'Teste', 'Critério de parada'].every((name) => assumptionHeader.includes(name)) &&
    assumptionRows.some((row) => /PRE-\d+/.test(row)),
  'premissa com categoria, teste e parada',
);

const requirements = section(6);
const requirementHeader = rows(requirements).find((line) => /^\|\s*ID\s*\|/.test(line)) || '';
add(
  'G1.requisitos',
  requirementHeader.includes('Critério observável') &&
    dataRows(requirements, /^\|\s*ID\s*\|/).some((row) => /RF-\d+/.test(row)),
  'requisito RF-nn com critério observável',
);

const dependencies = section(8);
const openQuestions = section(9);
if (/Nenhuma pergunta aberta/i.test(openQuestions)) {
  add('perguntas-abertas', true, 'nenhuma pergunta em aberto declarada');
} else {
  const questionHeader = rows(openQuestions).find((line) => /^\|\s*ID\s*\|/.test(line)) || '';
  const questionRows = dataRows(openQuestions, /^\|\s*ID\s*\|/);
  add(
    'perguntas-abertas',
    questionHeader.includes('Dono') &&
      questionRows.length > 0 &&
      questionRows.every((row) => filled(cells(row)[2])),
    'pergunta aberta com dono',
  );
}

if (/Nenhum desvio/i.test(dependencies)) {
  add('G6.desvios', true, 'nenhum desvio declarado');
} else {
  const deviationHeader = rows(dependencies).find((line) => /^\|\s*ID\s*\|/.test(line)) || '';
  const deviationRows = dataRows(dependencies, /^\|\s*ID\s*\|/);
  add(
    'G6.desvios',
    ['Aprovação', 'Guarda'].every((name) => deviationHeader.includes(name)) &&
      deviationRows.length > 0 &&
      deviationRows.every((row) => filled(cells(row)[3]) && filled(cells(row)[4])),
    'desvio com aprovação e guarda',
  );
}

const approval = section(10);
add(
  'aprovacao',
  filled(field('Aprovado por', approval)) && filled(field('Data', approval)),
  'aprovação com nome e data',
);

add(
  'sem-placeholders',
  !/\{[^}\n]+\}/.test(text) && !/\bTBD\b/i.test(text),
  'nenhum placeholder ou TBD pendente',
);

for (const check of checks) {
  console.log(`${check.ok ? 'PASS' : 'FAIL'} ${check.id} — ${check.detail}`);
}

const failures = checks.filter((check) => !check.ok);
if (expectFail) {
  if (failures.length === 0) {
    console.error('Esperava falha, mas o arquivo passou em todas as verificações.');
    process.exit(1);
  }
  console.log(`OK (falha esperada): ${failures.length} verificação(ões) falharam.`);
  process.exit(0);
}

if (failures.length > 0) {
  console.error(`${failures.length} verificação(ões) falharam.`);
  process.exit(1);
}
console.log(`OK: ${checks.length} verificações de forma passaram.`);
