#!/usr/bin/env node
// Verifica somente presença e forma dos campos do ADR. Julgamento semântico é do modelo.
import fs from 'node:fs';

const args = process.argv.slice(2);
const usage = 'Uso: node scripts/check-adr.mjs <arquivo.md> [--expect-fail]\n\n--expect-fail  inverte o resultado esperado (para fixtures inválidos).';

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
const filled = (value) => {
  const clean = String(value || '').trim().replace(/^["']|["']$/g, '');
  return Boolean(clean) && !/^\.{2,}$/.test(clean) && !/^\{[^{}]*\}$/.test(clean) && !/^TBD$/i.test(clean);
};

const fmMatch = text.match(/^---\n([\s\S]*?)\n---/);
add('frontmatter', Boolean(fmMatch), 'frontmatter presente');
const meta = {};
if (fmMatch) {
  for (const line of fmMatch[1].split('\n')) {
    const pair = line.match(/^([a-z-]+):\s*(.*)$/);
    if (pair) meta[pair[1]] = pair[2].trim();
  }
}

for (const name of ['status', 'date', 'decision-makers', 'consulted', 'informed', 'confidence', 'prd', 'origin']) {
  add(`meta.${name}`, filled(meta[name]), `${name} preenchido`);
}

const status = String(meta.status || '').toLowerCase();
add(
  'A7.status-valido',
  /^(proposed|rejected|accepted|deprecated|superseded(\s+by\s+adr-\d+)?)$/.test(status),
  'status em valor conhecido',
);

if (status === 'accepted') {
  add(
    'A7.aprovacao',
    filled(meta['approved-by']) && filled(meta['approved-at']),
    'accepted com aprovador e data observáveis',
  );
} else {
  add('A7.aprovacao', true, 'status não aceito não exige aprovação');
}

if (status.startsWith('superseded')) {
  add(
    'A8.supersede',
    filled(meta['superseded-by']) || /adr-\d+/i.test(status),
    'superseded referencia o ADR anterior',
  );
} else {
  add('A8.supersede', true, 'sem supersede declarado');
}

const headings = [];
for (let i = 1; i <= 12; i += 1) {
  const match = text.match(new RegExp(`^## ${i}\\.`, 'm'));
  headings.push(match ? match.index : -1);
  add(`H${i}`, Boolean(match), `seção ${i} presente`);
}
add(
  'ordem',
  headings.every((index, i) => index >= 0 && (i === 0 || index > headings[i - 1])),
  'seções 1..12 em ordem',
);

const section = (number) => {
  const start = headings[number - 1];
  if (start < 0) return '';
  const end = number < 12 ? headings[number] : text.length;
  return text.slice(start, end);
};
const body = (number) => section(number).split('\n').slice(1).join('\n');
const bullets = (sec) => sec.split('\n').filter((line) => /^-\s+\S/.test(line));
const cells = (row) => row.split('|').slice(1, -1).map((cell) => cell.trim());
const rows = (sec) => sec.split('\n').filter((line) => line.startsWith('|'));
const dataRows = (sec, headerPattern) =>
  rows(sec).filter((line) => !headerPattern.test(line) && !/^\|[\s|:-]+\|$/.test(line));

const nonEmpty = (sec) => filled(body(sec).replace(/^#.*$/gm, '').trim());
add('A3.contexto', nonEmpty(1), 'contexto preenchido');
add('A3.drivers', bullets(section(2)).length > 0, 'decision drivers presentes');

const options = bullets(section(3));
add(
  'A4.alternativas',
  options.length >= 2 || /única opção viável/i.test(section(3) + section(4)),
  'opções comparadas ou opção única justificada',
);

add('A4.outcome', nonEmpty(4) && /porque|because/i.test(section(4)), 'decisão com justificativa');

const consequences = section(5);
add(
  'A5.consequencias',
  /Good, because/i.test(consequences) && /Bad, because/i.test(consequences),
  'consequências positiva e negativa',
);

const prosCons = section(6);
add(
  'A4.pros-cons',
  (prosCons.match(/^###\s+\S/gm) || []).length >= 2 &&
    /Good, because/i.test(prosCons) &&
    /Bad, because/i.test(prosCons),
  'prós e contras por opção',
);

add('A6.confirmacao', nonEmpty(7), 'confirmação preenchida');

const dev = section(8);
const dependField = dev.match(/^-\s*depende-de:\s*(.+)$/m);
add('A9.depende-de', filled(dependField ? dependField[1] : ''), 'depende-de preenchido');

const trace = section(9);
const prdField = trace.match(/^-\s*PRD:\s*(.+)$/m);
const originField = trace.match(/^-\s*Requisito ou seção de origem:\s*(.+)$/m);
add(
  'A1.rastreabilidade',
  filled(prdField ? prdField[1] : '') && filled(originField ? originField[1] : ''),
  'PRD e origem citados',
);

const deviation = section(10);
if (/Nenhum desvio/i.test(deviation)) {
  add('A9.desvio', true, 'nenhum desvio declarado');
} else {
  const header = rows(deviation).find((line) => /^\|\s*ID\s*\|/.test(line)) || '';
  const deviationRows = dataRows(deviation, /^\|\s*ID\s*\|/);
  add(
    'A9.desvio',
    ['Aprovação', 'Guarda'].every((name) => header.includes(name)) &&
      deviationRows.length > 0 &&
      deviationRows.every((row) => filled(cells(row)[3]) && filled(cells(row)[4])),
    'desvio com aprovação e guarda',
  );
}

const questions = section(11);
if (/Nenhuma pergunta aberta/i.test(questions)) {
  add('A9.perguntas', true, 'nenhuma pergunta em aberto declarada');
} else {
  const header = rows(questions).find((line) => /^\|\s*ID\s*\|/.test(line)) || '';
  const questionRows = dataRows(questions, /^\|\s*ID\s*\|/);
  add(
    'A9.perguntas',
    header.includes('Dono') &&
      questionRows.length > 0 &&
      questionRows.every((row) => filled(cells(row)[2])),
    'pergunta aberta com dono',
  );
}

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
