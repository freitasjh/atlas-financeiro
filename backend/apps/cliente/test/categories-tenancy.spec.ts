import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * RF-11 — a fatia continua escopada por `user_id`; nenhum `tenant_id` entra no
 * módulo de `categories` nem na migration `002`. Comentário explicativo que
 * apenas NEga o campo também conta? Não: a varredura remove comentários antes
 * de medir uso real.
 */
const ROOT = path.resolve(process.cwd());
const SRC_CATEGORIES = path.join(ROOT, 'apps/cliente/src/categories');
const MIGRATION_002 = path.join(ROOT, 'migrations/002_cliente_categories.sql');

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(full));
    else if (entry.name.endsWith('.ts')) out.push(full);
  }
  return out;
}

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:])\/\/.*$/gm, '$1 ');
}

const usages = (source: string, term: string): number =>
  stripComments(source).split(term).length - 1;

describe('RF-11 — escopo por user_id, sem tenant_id', () => {
  it('whenModuleAndMigrationAreScanned_thenZeroTenantIdUsage', () => {
    const files = [...sourceFiles(SRC_CATEGORIES), MIGRATION_002];
    expect(files.length).toBeGreaterThan(0);
    const hits = files.flatMap((file) => {
      const count = usages(readFileSync(file, 'utf8'), 'tenant_id');
      return count > 0 ? [{ file: path.relative(ROOT, file), count }] : [];
    });
    expect(hits).toEqual([]);
  });

  it('whenModuleScanned_thenEveryQueryFiltersByUserId', () => {
    const service = readFileSync(
      path.join(SRC_CATEGORIES, 'categories.service.ts'),
      'utf8',
    );
    expect(service).toContain('eq(categories.userId, userId)');
    expect(service).toContain('eq(transactionsUsage.userId, userId)');
    expect(service).not.toMatch(/\.where\(\s*eq\(categories\.id, id\)\s*\)/);
  });
});
