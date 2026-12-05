import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * NFR-02 — gate de build/typecheck da fatia: scripts canônicos existem,
 * manifests intocados, borda de transferência sem import cruzado/Supabase.
 */
const ROOT = path.resolve(process.cwd(), '..');
const BACKEND = path.resolve(process.cwd());
const SRC = path.join(BACKEND, 'apps/cliente/src/transactions');

function git(args: string[]): string {
  return execFileSync('git', args, {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory()
      ? sourceFiles(full)
      : entry.name.endsWith('.ts')
        ? [full]
        : [];
  });
}

describe('NFR-02 — build e typecheck da fatia de transferência', () => {
  it('whenBackendPackageIsInspected_thenBuildAndTypecheckScriptsExist', () => {
    const pkg = JSON.parse(readFileSync(path.join(BACKEND, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>;
    };
    expect(pkg.scripts.build).toContain('nest build cliente');
    expect(pkg.scripts.typecheck).toContain('tsc --noEmit');
  });

  it('whenManifestsAreInspected_thenPackageAndLockAreUnchanged', () => {
    const changed = git([
      'diff',
      '--name-only',
      '--',
      'backend/package.json',
      'backend/package-lock.json',
    ]);
    expect(changed.trim()).toBe('');
  });

  it('whenTransferSourceIsScanned_thenNoSupabaseOrCrossAppImportExists', () => {
    for (const file of sourceFiles(SRC)) {
      const source = readFileSync(file, 'utf8');
      const relative = path.relative(BACKEND, file);
      expect(source, relative).not.toMatch(/@supabase/);
      expect(source, relative).not.toMatch(/Database\['public'\]/);
      expect(source, relative).not.toMatch(/apps\/control-plane/);
    }
  });

  it('whenTransferRouteIsInspected_thenPostTransferIsDeclaredOnce', () => {
    const source = readFileSync(path.join(SRC, 'transactions.controller.ts'), 'utf8');
    expect(source.match(/@Post\('transfer'\)/g)).toHaveLength(1);
  });
});
