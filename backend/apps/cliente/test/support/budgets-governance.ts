import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * budgets-nest — sincronização de governança após o cutover do frontend.
 * Exceção NOMINAL: só as duas travas antigas renomeadas podem sair no diff;
 * nenhuma outra deleção de `frontend/`/`supabase/` é permitida.
 */
export const BUDGETS_RENAMED_GUARDS = [
  'frontend/src/components/shadcn/__tests__/shadcn-budgets-boundary.spec.ts',
  'frontend/src/modules/budgets/__tests__/shadcn-budgets-boundary.spec.ts',
] as const;

/** 6 paths migrados: 2 guards renomeados + tela, fachada, spec e roteador. */
export const BUDGETS_MIGRATED_PATHS = [
  ...BUDGETS_RENAMED_GUARDS,
  'frontend/src/modules/budgets/pages/BudgetsScreen.tsx',
  'frontend/src/modules/budgets/service/budgets.service.ts',
  'frontend/src/modules/budgets/service/__tests__/budgets.service.spec.ts',
  'frontend/src/routes/router-orcamentos.spec.tsx',
] as const;

export function outsideBudgetRenamedGuards(deleted: readonly string[]): string[] {
  const allowed = new Set<string>(BUDGETS_RENAMED_GUARDS);
  return deleted.filter((item) => !allowed.has(item));
}

/** Prova positiva: as duas renomeações aconteceram de fato; sem exceção muda. */
export function missingBudgetRenamedGuards(deleted: readonly string[]): string[] {
  const present = new Set(deleted);
  return BUDGETS_RENAMED_GUARDS.filter((item) => !present.has(item));
}

/**
 * Autoridade de conflito é o envelope 409; frontend não chama `supabase.rpc/from`.
 * Arquivo deletado é lido de HEAD para não transformar a checagem em vacuidade.
 */
export function budgetsMigratedSupabaseCalls(root: string): string[] {
  const hits: string[] = [];
  for (const relative of BUDGETS_MIGRATED_PATHS) {
    const absolute = path.join(root, relative);
    const source = existsSync(absolute)
      ? readFileSync(absolute, 'utf8')
      : execFileSync('git', ['show', `HEAD:${relative}`], { cwd: root, encoding: 'utf8' });
    if (/supabase\.(rpc|from)\b/.test(source)) hits.push(relative);
  }
  return hits;
}
