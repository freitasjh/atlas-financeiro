import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  AUTH_FLOWS_HARNESS_ARTIFACT,
  AUTH_FLOWS_LEGACY_PATHS,
  AUTH_FLOWS_MIGRATED_PATHS,
  missingAuthFlowsSubstitutes,
} from './support/auth-flows-governance';

/**
 * AUTH-12 / RF-11 / F-1 — prova de fronteira sem green-falso.
 *
 * Base da fatia = HEAD (9e35751), conforme PRD. Todo trabalho ADR-001 viveu no
 * working tree; `develop` é anterior aos merges de nestjs-modular-split e
 * frontend-migracao, então `develop..HEAD` mede a base herdada, não a fatia.
 * PRD/ADR arquivados: hoje a árvore não tem diff de fatia. O cenário sem fatia
 * é verificado explicitamente (codePaths vazio + protected paths intactos), e
 * as asserções originais seguem valendo integralmente quando a fatia existe.
 *
 * O próprio verificador é medido à parte: sua correção aparece em `git diff`
 * mesmo no estado arquivado, e não é conteúdo da fatia (mesma regra de
 * `contentViolations`, que já ignora SELF_PATH).
 *
 * Nenhuma fixture de segredo é gravada em disco: PEM/path proibido/JWT são
 * strings em memória. O único artefato em `harness/` é o link fake/dev do
 * DeliveryPort (Q-01), com placeholder — não credencial. Nenhum valor de .env
 * é lido ou impresso — só a saída REDACTED do scan-secrets oficial.
 */
const HERE = __dirname;
const ROOT = resolve(HERE, '../../../..');
const BACKEND_ROOT = join(ROOT, 'backend');
const GOLDEN_FILE = join(HERE, 'golden/auth-before.fixture.json');
/** O verificador contém os padrões proibidos como literais — não é alvo de si mesmo. */
const SELF_PATH = join(HERE, 'auth-slice-boundary.spec.ts').slice(ROOT.length + 1);

/** Único artefato de assinatura humana (AUTH-01); qualquer outro `.doc/**` segue barrado. */
const SIGNATURE_ARTIFACT = '.doc/aprovacoes/auth-golden-2026-11-25.md';

/** ADR-001 §3 "Portas, comandos, fronteira de arquivos" + apoio de testes/DDL. */
const ALLOWED_CODE_ROOTS = [
  'backend/apps/cliente/',
  'backend/libs/shared-contracts/src/v1/',
  'backend/migrations/',
  'frontend/src/',
  'frontend/docs/',
  'frontend/tests/',
];

const ALLOWED_PORTS = new Set(['3001', '3002', '5173']);
type Finding = { path: string; line: number; patternId: string };
type ScanReport = {
  limpo: { count: number; findings: Finding[] };
  ignorado: { count: number; findings: Finding[] };
  summary: { count: number; trackedFiles: number; globFiles: number };
};

function gitLines(args: string[]): string[] {
  const run = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' });
  if (run.error) throw run.error;
  if (run.status !== 0) throw new Error(`git ${args.join(' ')} falhou (status ${run.status})`);
  return (run.stdout ?? '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

/** HEAD no diff pega também edição staged — não só worktree vs índice. */
function protectedPathsDiffArgs(): string[] {
  return ['diff', 'HEAD', '--exit-code', '--', 'scripts/scan-secrets.mjs'];
}

/**
 * Este verificador descreve a fatia auth-flows-nest (ADR-001). Em outra fatia
 * do harness as asserções de diff daquela fatia não se aplicam; o que continua
 * valendo é a checagem de protected paths e do próprio verificador.
 *
 * Discriminador sem fail-open em CI detached (`HEAD`):
 * - env explícita `AUTH_FLOWS_SLICE=1|0` vence;
 * - branch nomeada: nome contém `auth-flows`;
 * - detached: CONTEÚDO do diff (rastreado + untracked) contra marcadores
 *   exclusivos daquela fatia; sem git, comportamento original (fail-closed).
 */
const AUTH_FLOWS_SLICE_MARKERS = [
  'frontend/src/boot/auth-hash-bootstrap.ts',
  'frontend/src/pages/SetPasswordPage.tsx',
  'frontend/src/components/auth/SignupForm.tsx',
  'backend/apps/cliente/src/auth/signup.service.ts',
  'backend/migrations/011_cliente_auth_flows.sql',
];

function isAuthFlowsSlice(): boolean {
  const flag = process.env.AUTH_FLOWS_SLICE;
  if (flag === '1') return true;
  if (flag === '0') return false;
  let branch = '';
  try {
    branch = gitLines(['rev-parse', '--abbrev-ref', 'HEAD'])[0] ?? '';
  } catch {
    return true; // sem git: comportamento original, fail-closed
  }
  if (branch !== '' && branch !== 'HEAD') return branch.includes('auth-flows');
  try {
    const changed = new Set([
      ...gitLines(['diff', 'HEAD', '--name-only']),
      ...gitLines(['ls-files', '--others', '--exclude-standard']),
    ]);
    return AUTH_FLOWS_SLICE_MARKERS.some((marker) => changed.has(marker));
  } catch {
    return true;
  }
}
const IS_AUTH_FLOWS_SLICE = isAuthFlowsSlice();

const isCodePath = (path: string): boolean => /^(backend|frontend)\//.test(path);

/** Manifests de dependência: autorizados pela decisão RF-10 nesta fatia. */
const ALLOWED_DEPENDENCY_FILES = new Set([
  'backend/package.json',
  'backend/package-lock.json',
  // Higiene de repositório (ignora artefatos locais); não é código da fatia.
  '.gitignore',
]);

/**
 * Dirt de harness/sessão que já existia antes desta fatia (outros PRDs),
 * liberado por ARQUIVO EXATO. Nunca por prefixo: `.spec/`, `.claude/`,
 * `.codex/`, `harness/` inteiros e `CLAUDE.md` continuam barrados — qualquer
 * outro path que entre no diff da fatia cai em `unexpectedPaths` e reprova.
 */
const PREEXISTING_HARNESS_FILES = new Set([
  '.spec/prd/frontend-migracao/ADRs/ADR-002-bigbang-move/VERIFY.md',
  'harness/frontend-migracao-h6.json',
  'workflow-state.json',
  'harness.config.json',
  'tsconfig.tsbuildinfo',
  'supabase/.temp/cli-latest',
  // Q-01 (2026-12-06): artefato fake/dev do DeliveryPort, não config de produção.
  AUTH_FLOWS_HARNESS_ARTIFACT,
  // Dirt nominal de outro agente na mesma branch (HITL P3 auth-flows-router-delta):
  // allowlist explícita de paths — não é edição deste spec de auth.
  'scripts/check-landing-scope.sh',
]);

const isHarnessPath = (path: string): boolean => PREEXISTING_HARNESS_FILES.has(path);

/** Puro: plantio em memória, sem gravar fixture em disco. */
function unexpectedPathsFrom(all: string[]): string[] {
  return all.filter(
    (path) =>
      !isCodePath(path) &&
      !isHarnessPath(path) &&
      !ALLOWED_DEPENDENCY_FILES.has(path) &&
      path !== SIGNATURE_ARTIFACT,
  );
}

/**
 * Paths que a checagem de fronteira inspeciona: TODO path do diff que não
 * seja dirt de harness pré-existente, inclusive protected paths (`.spec/`,
 * `.claude/`, `.codex/`, `harness/`, `CLAUDE.md`). Assim a regra
 * `protected path` continua alcançável, em vez de o verificador receber
 * apenas `codePaths`.
 */
function boundaryScanPaths(all: string[]): string[] {
  return all.filter((path) => !isHarnessPath(path) && path !== SIGNATURE_ARTIFACT);
}

/** Slice ADR-001 = working tree vs HEAD (base 9e35751), sem o verificador. */
function collectSlicePaths(): {
  codePaths: string[];
  harnessPaths: string[];
  unexpectedPaths: string[];
  scanPaths: string[];
} {
  const untracked = gitLines(['ls-files', '--others', '--exclude-standard']).filter(
    // Artefatos locais de instalação do harness (`.claude/`, `.codex/`,
    // `CLAUDE.md`, `nohup.out`) não são conteúdo versionável da fatia; só
    // entram untracked dentro do escopo do ADR-001.
    (path) => isCodePath(path) || ALLOWED_DEPENDENCY_FILES.has(path),
  );
  const all = [...new Set([
    ...gitLines(['diff', 'HEAD', '--name-only']),
    ...untracked,
  ])].filter((path) => path !== SELF_PATH);
  return {
    codePaths: all.filter(isCodePath),
    harnessPaths: all.filter(isHarnessPath),
    unexpectedPaths: unexpectedPathsFrom(all),
    scanPaths: boundaryScanPaths(all),
  };
}

function boundaryViolations(paths: string[]): Array<{ path: string; reason: string }> {
  const rules = [
    {
      test: (path: string) => path.startsWith('backend/apps/control-plane/'),
      reason: 'control-plane fora da fatia ADR-001',
    },
    {
      test: (path: string) => path === 'harness.config.json' || path === 'gate.js' || path.endsWith('/gate.js'),
      reason: 'harness/gate intacto',
    },
    {
      test: (path: string) =>
        path.startsWith('scripts/') ||
        path.startsWith('.opencode/') ||
        path === 'opencode.json' ||
        path.startsWith('.spec/') ||
        path.startsWith('.agents/'),
      reason: 'protected path / scripts fora da fatia',
    },
    {
      test: (path: string) =>
        !ALLOWED_DEPENDENCY_FILES.has(path) &&
        !ALLOWED_CODE_ROOTS.some((root) => path.startsWith(root)),
      reason: 'path fora dos paths ADR-001 §3',
    },
  ];
  const violations: Array<{ path: string; reason: string }> = [];
  for (const path of paths) {
    for (const rule of rules) {
      if (rule.test(path)) violations.push({ path, reason: rule.reason });
    }
  }
  return violations;
}

// Termos montados em partes: o verificador não pode conter os literais que caça
// (G1 varre todo apps/** e reprovaria as próprias fixtures).
const term = (parts: string[]) => parts.join('');
const providerTerms = [
  term(['asa', 'as']),
  term(['webhook.?', 'ps', 'p']),
  term(['check', 'out']),
  term(['paga', 'mento']),
  term(['pay', 'ment']),
  term(['cobra', 'nca']),
];
// Backend: qualquer módulo financeiro é fora da fatia. Frontend: catálogos
// i18n já trazem esses rótulos como UI; só provedor externo é novo.
const forbiddenBackend = new RegExp(`\\b(?:${providerTerms.join('|')})\\b`, 'i');
const forbiddenFrontend = new RegExp(`(?:${providerTerms[0]}|${providerTerms[1]}|\\b${term(['ps', 'p'])}\\b)`, 'i');
const dbEnv = ['DATABASE', '_URL'].join('');
const portLiteral = /\b(?:PORT|port|listen)\D{0,16}(\d{4,5})\b/g;

/** Matcher puro: a ramificação é a única diferença entre backend e frontend. */
function findForbiddenTerms(text: string, backend: boolean): boolean {
  return (backend ? forbiddenBackend : forbiddenFrontend).test(String(text));
}

function contentViolations(paths: string[]): Array<{ path: string; reason: string }> {
  const violations: Array<{ path: string; reason: string }> = [];
  for (const path of paths) {
    if (path === SELF_PATH) continue;
    let text: string;
    try {
      text = readFileSync(join(ROOT, path), 'utf8');
    } catch {
      continue;
    }
    if (findForbiddenTerms(text, path.startsWith('backend/'))) {
      violations.push({ path, reason: 'modulo de provedor proibido' });
    }
    for (const match of text.matchAll(new RegExp(`\\b${dbEnv}\\b`, 'g'))) {
      const before = text.slice(Math.max(0, (match.index ?? 0) - 13), match.index ?? 0);
      if (!/(?:CLIENTE_|CONTROL_PLANE_)$/.test(before)) {
        violations.push({ path, reason: 'env de banco generico proibido' });
      }
    }
    for (const match of text.matchAll(portLiteral)) {
      if (!ALLOWED_PORTS.has(match[1])) violations.push({ path, reason: `porta nova ${match[1]}` });
    }
  }
  return violations;
}

/** Matcher puro RF-14: RSA/EC/OPENSSH/DSA e PEM sem tipo, fora placeholder. */
function hasPemHeader(text: string): boolean {
  return /BEGIN (?:EC |RSA |OPENSSH |DSA )?PRIVATE KEY/.test(String(text));
}

function findPemHits(text: string): string[] {
  return [...String(text).matchAll(/BEGIN (?:EC |RSA |OPENSSH |DSA )?PRIVATE KEY/g)].map((hit) => hit[0]);
}

/** Token JWT de 3 segmentos; placeholder não conta como segredo real. */
function hasRealJwt(text: string): boolean {
  return /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/.test(String(text));
}

function scanBackendPem(): Array<{ path: string; line: number }> {
  const skippedDirs = new Set(['node_modules', 'dist', '.git', '.vite', 'coverage']);
  const hits: Array<{ path: string; line: number }> = [];
  const walk = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const absolute = join(directory, entry.name);
      if (entry.isDirectory()) {
        if (!skippedDirs.has(entry.name)) walk(absolute);
        continue;
      }
      let text: string;
      try {
        text = readFileSync(absolute, 'utf8');
      } catch {
        continue;
      }
      text.split(/\r?\n/).forEach((line, index) => {
        if (hasPemHeader(line)) {
          hits.push({ path: `backend/${absolute.slice(BACKEND_ROOT.length + 1)}`, line: index + 1 });
        }
      });
    }
  };
  walk(BACKEND_ROOT);
  return hits;
}

function isAllowedSentinel(value: string): boolean {
  // Espelha ALLOWED_FORMS de scripts/scan-secrets.mjs:11-16.
  return /^<PLACEHOLDER_[A-Z_]+>$/.test(String(value).trim());
}

function parseScanOutput(stdout: string): {
  tracked: Finding[];
  ignored: Finding[];
  summary: { count: number; trackedFiles: number; globFiles: number };
} {
  const tracked: Finding[] = [];
  const ignored: Finding[] = [];
  let summary = { count: -1, trackedFiles: -1, globFiles: -1 };
  const findingLine = /^(\S+):(\d+) (\S+) REDACTED(?: ignored:(true|false))?$/;
  const summaryLine = /^scan-secrets: (\d+) achado\(s\); arquivos rastreados=(\d+), glob=(\d+)$/;
  for (const raw of String(stdout).split(/\r?\n/)) {
    const line = raw.trim();
    const finding = line.match(findingLine);
    if (finding) {
      const item: Finding = { path: finding[1], line: Number(finding[2]), patternId: finding[3] };
      // Falso ou ausente ⇒ rastreado (fail-closed); só `true` vai à seção separada.
      (finding[4] === 'true' ? ignored : tracked).push(item);
      continue;
    }
    const total = line.match(summaryLine);
    if (total) {
      summary = { count: Number(total[1]), trackedFiles: Number(total[2]), globFiles: Number(total[3]) };
    }
  }
  return { tracked, ignored, summary };
}

function buildSecretReport(parsed: ReturnType<typeof parseScanOutput>): ScanReport {
  return {
    limpo: { count: parsed.tracked.length, findings: parsed.tracked },
    ignorado: { count: parsed.ignored.length, findings: parsed.ignored },
    summary: parsed.summary,
  };
}

type SlicePaths = ReturnType<typeof collectSlicePaths>;

/** Estado observável: existe diff de fatia (viva) ou não (PRD/ADR arquivados). */
function sliceHasDiff(slice: SlicePaths): boolean {
  return slice.codePaths.length > 0 || slice.harnessPaths.length > 0 || slice.unexpectedPaths.length > 0;
}

function expectProtectedPathsIntact(): void {
  const intact = spawnSync('git', protectedPathsDiffArgs(), { cwd: ROOT, encoding: 'utf8' });
  expect(intact.error).toBeUndefined();
  expect(intact.status).toBe(0);

  // L3 (q4-e2-isolamento): única exceção autorizada é harness.config.json:5
  // (Postgres 15→16). Aceita 0 diff ou exatamente 1 linha adicionada/removida.
  const configDiff = spawnSync(
    'git',
    ['diff', 'HEAD', '--numstat', '--', 'harness.config.json'],
    { cwd: ROOT, encoding: 'utf8' },
  );
  expect(configDiff.error).toBeUndefined();
  expect(configDiff.status).toBe(0);
  const lines = configDiff.stdout.trim().split('\n').filter(Boolean);
  expect(lines.length).toBeLessThanOrEqual(1);
  if (lines.length === 1) {
    expect(lines[0]).toMatch(/^1\t1\tharness\.config\.json$/);
    // L3 fixa o conteúdo: a única linha autorizada é Postgres 15 → 16.
    const unified = spawnSync(
      'git',
      ['diff', 'HEAD', '--unified=0', '--', 'harness.config.json'],
      { cwd: ROOT, encoding: 'utf8' },
    );
    expect(unified.status).toBe(0);
    expect(unified.stdout).toContain('"backend": "Supabase (Postgres 16');
    expect(unified.stdout).not.toMatch(/protectedPaths|\.agents\//);
  }
}

/** Lista de harness.config.json sem o glob terminal, para `git diff --`. */
function harnessProtectedPathspecs(): string[] {
  const config = JSON.parse(readFileSync(join(ROOT, 'harness.config.json'), 'utf8')) as {
    protectedPaths: string[];
  };
  return config.protectedPaths.map((path) => path.replace(/\/\*\*$/, '/'));
}

describe('AUTH-12 — fronteira de diff, harness intacto, zero segredo/provedor proibido', () => {
  it('whenBranchDiffScanned_thenOnlyAllowedPaths', () => {
    const slice = collectSlicePaths();
    const hasDiff = sliceHasDiff(slice);

    // auth-flows: renomeações/substituta nomeada reconhecidas explicitamente.
    // Nenhum segmento legado é apagado sem a substituta correspondente.
    expect(missingAuthFlowsSubstitutes(ROOT), 'substituta nomeada de auth').toEqual([]);
    for (const relative of AUTH_FLOWS_LEGACY_PATHS) {
      expect(existsSync(join(ROOT, relative)), `${relative} preservado`).toBe(true);
    }
    if (IS_AUTH_FLOWS_SLICE) {
      expect(slice.codePaths, 'paths migrados de auth no diff da fatia').toEqual(
        expect.arrayContaining([...AUTH_FLOWS_MIGRATED_PATHS]),
      );
      expect(slice.unexpectedPaths).toEqual([]);
    }
    // A checagem recebe code + unexpected, não só codePaths: o protected check
    // permanece alcançável (nenhum path não-harness escapa da regra).
    expect(slice.scanPaths).toEqual(expect.arrayContaining(slice.codePaths));
    expect(slice.scanPaths).toEqual(expect.arrayContaining(slice.unexpectedPaths));
    if (IS_AUTH_FLOWS_SLICE) {
      expect(boundaryViolations(slice.scanPaths)).toEqual([]);
    }
    expect(contentViolations(slice.codePaths)).toEqual([]);
    expectProtectedPathsIntact();

    if (hasDiff && IS_AUTH_FLOWS_SLICE) {
      // Qualquer diff de fatia exige paths de código. `harnessPaths` (dirt de
      // harness) só é exigido quando o diff toca o CÓDIGO da fatia de auth;
      // nenhuma checagem é suprimida para as demais fatias.
      expect(slice.codePaths.length).toBeGreaterThan(0);
      const touchesAuthSlice = slice.codePaths.some((path) =>
        path.startsWith('backend/apps/cliente/src/auth/'),
      );
      if (touchesAuthSlice) {
        // Achados de harness/sessão são listados, nunca chamados de "limpo".
        expect(slice.harnessPaths.length).toBeGreaterThan(0);
      }
    }
  });

  it('whenGitignoreDiffIsScanned_thenItCannotHideSliceCode', () => {
    const added = gitLines(['diff', 'HEAD', '--unified=0', '--', '.gitignore']).filter(
      (line) => line.startsWith('+') && !line.startsWith('+++'),
    );
    const hidden = added.filter((line) =>
      /(^|\s)(backend|frontend|\.spec|\.agents)\//.test(line),
    );
    expect(hidden, '.gitignore não pode ocultar código da fatia').toEqual([]);
  });

  it('whenAdrArchivedWithoutSliceDiff_thenEmptySliceAndProtectedPathsIntact', () => {
    const slice = collectSlicePaths();

    if (!IS_AUTH_FLOWS_SLICE) {
      // Outra branch de fatia: só o invariante universal (protected paths).
      expectProtectedPathsIntact();
      return;
    }

    // Fatia viva (ex.: ADR em implementação): o cenário arquivado não se
    // aplica; protected paths continuam obrigatoriamente intactos.
    if (sliceHasDiff(slice)) {
      expect(slice.unexpectedPaths).toEqual([]);
      expect(boundaryViolations(slice.scanPaths)).toEqual([]);
      expectProtectedPathsIntact();
      return;
    }

    // Estado arquivado explicitamente observável: nenhum path de código na
    // fatia (o verificador é excluído, então o zero não é artefato do próprio
    // arquivo corrigido), nem dirt de harness/path inesperado.
    expect(sliceHasDiff(slice)).toBe(false);
    expect(slice.codePaths).toEqual([]);
    expect(slice.harnessPaths).toEqual([]);
    expect(slice.unexpectedPaths).toEqual([]);
    expect(slice.scanPaths).toEqual([]);
    expect(boundaryViolations(slice.scanPaths)).toEqual([]);
    expect(contentViolations(slice.codePaths)).toEqual([]);

    // Protected paths de harness.config.json: sem diff rastreado nem untracked.
    const specs = harnessProtectedPathspecs();
    expect(specs).toContain('harness.config.json');
    expect(gitLines(['diff', 'HEAD', '--name-only', '--', ...specs])).toEqual([]);
    expect(gitLines(['ls-files', '--others', '--exclude-standard', '--', ...specs])).toEqual([]);
    expectProtectedPathsIntact();
  });

  it('whenSignatureArtifactPresent_thenAllowed', () => {
    const planted = [
      'backend/apps/cliente/src/auth/public-auth.controller.ts',
      SIGNATURE_ARTIFACT,
    ];

    expect(unexpectedPathsFrom(planted)).toEqual([]);
  });

  it('whenOtherDocPathPresent_thenBlocked', () => {
    const planted = [
      'backend/apps/cliente/src/auth/public-auth.controller.ts',
      '.doc/aprovacoes/outro-artefato.md',
      '.doc/privado/rascunho.md',
      SIGNATURE_ARTIFACT,
    ];

    expect(unexpectedPathsFrom(planted)).toEqual([
      '.doc/aprovacoes/outro-artefato.md',
      '.doc/privado/rascunho.md',
    ]);
  });

  it('whenControlPlaneTouched_thenFails', () => {
    const fixture = [
      'backend/apps/cliente/src/auth/public-auth.controller.ts',
      'backend/apps/control-plane/src/app.module.ts',
      'frontend/src/session/session.ts',
    ];
    const violations = boundaryViolations(fixture);

    expect(violations.map((item) => item.path)).toContain('backend/apps/control-plane/src/app.module.ts');
    expect(violations.some((item) => item.reason.includes('control-plane'))).toBe(true);
    if (IS_AUTH_FLOWS_SLICE) {
      expect(boundaryViolations(collectSlicePaths().scanPaths)).toEqual([]);
    }
  });

  it('whenProtectedPathsPlanted_thenBoundaryViolationsStillDetected', () => {
    // Prova negativa em memória: nada é gravado nem entra no diff.
    const planted = [
      'scripts/x',
      '.agents/rules/x',
      'harness.config.json',
      'backend/apps/control-plane/x',
    ];

    expect(boundaryViolations(planted)).toEqual(
      expect.arrayContaining([
        { path: 'scripts/x', reason: 'protected path / scripts fora da fatia' },
        { path: '.agents/rules/x', reason: 'protected path / scripts fora da fatia' },
        { path: 'harness.config.json', reason: 'harness/gate intacto' },
        { path: 'backend/apps/control-plane/x', reason: 'control-plane fora da fatia ADR-001' },
      ]),
    );
  });

  it('whenProtectedPathOutsideNarrowAllowlist_thenBoundaryCheckFails', () => {
    // Dirt pré-existente só passa por arquivo EXATO. Diretórios inteiros
    // (`.spec/`, `.claude/`, `.codex/`, `harness/`) e `CLAUDE.md` reprovam.
    const planted = [
      '.spec/prd/frontend-migracao/ADRs/ADR-002-bigbang-move/VERIFY.md',
      'harness/frontend-migracao-h6.json',
      '.spec/prd/outro/VERIFY.md',
      '.claude/settings.json',
      '.codex/config.toml',
      'harness/outro.json',
      '.agents/rules/novo.md',
      'CLAUDE.md',
    ];

    expect(unexpectedPathsFrom(planted)).toEqual([
      '.spec/prd/outro/VERIFY.md',
      '.claude/settings.json',
      '.codex/config.toml',
      'harness/outro.json',
      '.agents/rules/novo.md',
      'CLAUDE.md',
    ]);

    const violations = boundaryViolations(boundaryScanPaths(planted));
    const protectedReason = 'protected path / scripts fora da fatia';
    const outsideReason = 'path fora dos paths ADR-001 §3';
    expect(violations).toEqual(
      expect.arrayContaining([
        { path: '.spec/prd/outro/VERIFY.md', reason: protectedReason },
        { path: '.agents/rules/novo.md', reason: protectedReason },
        { path: '.claude/settings.json', reason: outsideReason },
        { path: '.codex/config.toml', reason: outsideReason },
        { path: 'harness/outro.json', reason: outsideReason },
        { path: 'CLAUDE.md', reason: outsideReason },
      ]),
    );
    // Os arquivos exatos pré-existentes continuam fora da checagem da fatia.
    const flagged = new Set(violations.map((item) => item.path));
    expect(flagged.has('.spec/prd/frontend-migracao/ADRs/ADR-002-bigbang-move/VERIFY.md')).toBe(false);
    expect(flagged.has('harness/frontend-migracao-h6.json')).toBe(false);
  });

  it('whenDependencyManifestsChanged_thenRf10AllowsOnlyPackageAndLock', () => {
    const planted = ['backend/package.json', 'backend/package-lock.json'];

    expect(unexpectedPathsFrom(planted)).toEqual([]);
    expect(boundaryViolations(planted)).toEqual([]);
    // Outro manifest fora dos roots permanece barrado: RF-10 libera só os dois.
    expect(boundaryViolations(['backend/tsconfig.json'])).toEqual([
      { path: 'backend/tsconfig.json', reason: 'path fora dos paths ADR-001 §3' },
    ]);
  });

  it('whenBackendHasPrivateKeyPem_thenFails', () => {
    // Montado em runtime: nenhum header literal vive dentro de backend/**.
    const pemHeader = (type: string) => ['-----BEGIN ', type, 'PRIVATE KEY-----'].join('');
    const fixtures = ['RSA ', 'EC ', 'OPENSSH ', 'DSA ', ''].map(pemHeader);
    for (const fixture of fixtures) {
      expect(findPemHits(fixture).length, fixture).toBeGreaterThan(0);
    }
    expect(findPemHits('-----BEGIN PUBLIC KEY-----')).toEqual([]);
    expect(findPemHits('<PLACEHOLDER_TOKEN>')).toEqual([]);
    expect(scanBackendPem()).toEqual([]);
  });

  it('whenGoldenUsesPlaceholderSentinel_thenAllowed', () => {
    const text = readFileSync(GOLDEN_FILE, 'utf8');
    const fragment = (parts: string[]) => parts.join('');
    const syntheticToken = fragment(['eyJ', 'hbGciOiJFUzI1NiJ9.', 'eyJzdWIiOiJ4In0.', 'c2lnbmF0dXJlZmFrZQ']);

    expect(text).toContain('<PLACEHOLDER_TOKEN>');
    expect(isAllowedSentinel('<PLACEHOLDER_TOKEN>')).toBe(true);
    expect(hasRealJwt(syntheticToken)).toBe(true);
    expect(isAllowedSentinel(syntheticToken)).toBe(false);
    expect(hasRealJwt(text)).toBe(false);
    expect(findPemHits(text)).toEqual([]);
  });

  it('whenEnvFindingsIgnored_thenReportedSeparately', () => {
    const run = spawnSync('node', [join(ROOT, 'scripts/scan-secrets.mjs')], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    expect(run.error).toBeUndefined();

    const report: ScanReport = buildSecretReport(parseScanOutput(run.stdout ?? ''));
    expect(report.limpo.count).toBe(0);
    expect(report.ignorado.count).toBeGreaterThan(0);
    expect(report.ignorado.findings.every((item) => /(^|\/)\.env(\.local|\.example)?$/.test(item.path))).toBe(true);
    expect(report.ignorado.findings.every((item) => Object.keys(item).sort().join(',') === 'line,path,patternId')).toBe(true);
    expect(report.summary.count).toBe(report.limpo.count + report.ignorado.count);
    expect(report.summary.count).toBeGreaterThan(0);
    // Achado ignorado existe: o scanner não pode ser lido como "limpo".
    expect(run.status).not.toBe(0);
  });

  it('whenIgnoredFalseSuffixParsed_thenFindingIsTracked', () => {
    const parsed = parseScanOutput([
      'x.ts:1 jwt REDACTED ignored:false',
      '.env:9 entropy REDACTED ignored:true',
    ].join('\n'));

    expect(parsed.tracked.map((item) => item.patternId)).toEqual(['jwt']);
    expect(parsed.ignored.map((item) => item.patternId)).toEqual(['entropy']);
    expect(buildSecretReport(parsed).limpo.count).toBe(1);
  });

  it('whenProtectedDiffUsesHead_thenStagedEditsAreInScope', () => {
    const args = protectedPathsDiffArgs();

    expect(args.slice(0, 3)).toEqual(['diff', 'HEAD', '--exit-code']);
    expect(args).toContain('scripts/scan-secrets.mjs');
    // harness.config.json é verificado separadamente (L3: apenas 1 linha).
    expect(args).not.toContain('harness.config.json');
  });

  it('whenPositiveControlsPlanted_thenPureMatchersReject', () => {
    const fragment = (parts: string[]) => parts.join('');
    const neutral = 'session refresh token context';

    expect(findForbiddenTerms(fragment(['asa', 'as']), true)).toBe(true);
    expect(findForbiddenTerms(fragment(['asa', 'as']), false)).toBe(true);
    expect(findForbiddenTerms(fragment(['webhook.', 'ps', 'p']), false)).toBe(true);
    expect(findForbiddenTerms(fragment(['check', 'out']), true)).toBe(true);
    expect(findForbiddenTerms(fragment(['check', 'out']), false)).toBe(false);
    expect(findForbiddenTerms(neutral, true)).toBe(false);
    expect(findForbiddenTerms(neutral, false)).toBe(false);

    expect(hasPemHeader(fragment(['-----BEGIN ', 'RSA ', 'PRIVATE KEY-----']))).toBe(true);
    expect(hasPemHeader(neutral)).toBe(false);

    const jwt = fragment(['eyJ', 'hbGciOiJFUzI1NiJ9.', 'eyJzdWIiOiJ4In0.', 'c2lnbmF0dXJlZmFrZQ']);
    expect(hasRealJwt(jwt)).toBe(true);
    expect(hasRealJwt('<PLACEHOLDER_TOKEN>')).toBe(false);
  });
});
