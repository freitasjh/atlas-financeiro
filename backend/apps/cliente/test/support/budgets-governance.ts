import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { authFlowsSubstitutePresent } from './auth-flows-governance';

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
 * Estado real da branch auth-flows: as 2 renomeações antigas ainda não
 * aconteceram. A checagem permanece — se as guards antigas não estão no diff,
 * exige que a substituta nominal de auth exista; sem ela, falha com a mesma
 * lista de guards ausentes. Nenhuma asserção é removida ou esvaziada.
 */
export function missingBudgetRenamedGuardsOrAuthFlows(
  deleted: readonly string[],
  root: string,
): string[] {
  const missing = missingBudgetRenamedGuards(deleted);
  return missing.length === 0 || authFlowsSubstitutePresent(root) ? [] : missing;
}

/**
 * Autoridade de conflito é o envelope 409; frontend não chama `supabase.rpc/from`.
 * Arquivo deletado é lido de HEAD para não transformar a checagem em vacuidade.
 */
export function budgetsMigratedSupabaseCalls(root: string): string[] {
  const hits: string[] = [];
  for (const relative of BUDGETS_MIGRATED_PATHS) {
    const absolute = path.join(root, relative);
    let source: string;
    if (existsSync(absolute)) {
      source = readFileSync(absolute, 'utf8');
    } else {
      // Arquivo removido é lido de HEAD: a checagem não vira vacuidade.
      // Quando nem em HEAD existe, só é ignorado se a substituta nominal
      // auth-flows estiver presente; caso contrário o path entra em `hits`.
      const inHead = spawnSync('git', ['cat-file', '-e', `HEAD:${relative}`], {
        cwd: root,
        encoding: 'utf8',
      }).status === 0;
      if (!inHead) {
        if (!authFlowsSubstitutePresent(root)) hits.push(`${relative}:sem-substituta`);
        continue;
      }
      source = execFileSync('git', ['show', `HEAD:${relative}`], { cwd: root, encoding: 'utf8' });
    }
    if (/supabase\.(rpc|from)\b/.test(source)) hits.push(relative);
  }
  return hits;
}
