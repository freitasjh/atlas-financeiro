import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const SRC = path.join(ROOT, 'apps/cliente/src/budgets');
const APP_MODULE = path.join(ROOT, 'apps/cliente/src/app.module.ts');
const MIGRATION = path.join(ROOT, 'migrations/010_cliente_budgets.sql');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? sourceFiles(full) : entry.name.endsWith('.ts') ? [full] : [];
  });
}

const FORBIDDEN = [
  /auth\.uid\s*\(/,
  /tenant_id/,
  /public\.categories/,
  /budgets_user_category_month_key['"`][^)]*\.includes/,
  /\bDROP\s+TABLE\b/i,
  /\bTRUNCATE\b/i,
  /SET\s+ROLE/i,
];

const PRODUCTION_CLAIM =
  /isolamento\s+(?:multi-?tenant\s+)?(?:garantido|verificado|provado)\s+em\s+produ[cç][aã]o/i;

/** NFR-02 — prova local E1; E2 aberto; nenhuma afirmação de isolamento em produção. */
describe('NFR-02 — módulo budgets sem auth.uid/tenant/claim de produção', () => {
  it('whenModuleScanned_thenNoForbiddenMechanismOrProductionClaim', () => {
    const files = [...sourceFiles(SRC), MIGRATION];
    const hits: string[] = [];
    for (const file of files) {
      const relative = path.relative(ROOT, file);
      readFileSync(file, 'utf8')
        .split(/\r?\n/)
        .forEach((line, index) => {
          if (FORBIDDEN.some((pattern) => pattern.test(line)) || PRODUCTION_CLAIM.test(line)) {
            hits.push(`${relative}:${index + 1}:${line.trim()}`);
          }
        });
    }
    expect(hits).toEqual([]);
  });

  it('whenOwnerPropagationRead_thenUsesPrincipalSubAndTransactionScopedGuc', () => {
    const service = readFileSync(path.join(SRC, 'budgets.service.ts'), 'utf8');
    const controller = readFileSync(path.join(SRC, 'budgets.controller.ts'), 'utf8');
    expect(service).toContain("set_config('app.cliente_sub'");
    expect(service).toContain('db.transaction');
    expect(service).toContain('Principal.sub');
    expect(controller).toContain('@UseGuards(AuthGuard)');
    expect(controller).toContain('request.principal.sub');
  });

  it('whenAppModuleRead_thenBudgetsModuleIsRegistered', () => {
    const module = readFileSync(APP_MODULE, 'utf8');
    expect(module).toContain("from './budgets/budgets.module'");
    expect(module).toMatch(/imports:\s*\[[\s\S]*BudgetsModule/);
  });
});
