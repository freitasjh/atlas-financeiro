import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * NFR-06 — gate de build/typecheck. O teste assere os scripts canônicos (os
 * comandos rodam no aceite da unidade) e que manifests não foram trocados.
 */
const ROOT = path.resolve(process.cwd(), '..');
const BACKEND = path.resolve(process.cwd());

function git(args: string[]): string {
  return execFileSync('git', args, {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

describe('NFR-06 — build e typecheck sem erro', () => {
  it('whenBackendPackageInspected_thenBuildAndTypecheckScriptsExist', () => {
    const pkg = JSON.parse(readFileSync(path.join(BACKEND, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>;
    };
    expect(pkg.scripts.build).toContain('nest build cliente');
    expect(pkg.scripts.build).toContain('nest build control-plane');
    expect(pkg.scripts.typecheck).toContain('tsc --noEmit');
  });

  it('whenManifestsInspected_thenPackageAndLockAreUnchanged', () => {
    const changed = git([
      'diff',
      '--name-only',
      '--',
      'backend/package.json',
      'backend/package-lock.json',
    ]);
    expect(changed.trim()).toBe('');
  });
});
