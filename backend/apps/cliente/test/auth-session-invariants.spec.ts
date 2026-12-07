import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { INTERNAL_MIGRATED_PATHS } from './support/internal-cutover';

const ROOT = path.resolve(process.cwd(), '..');
const AUTH_DIR = path.resolve(process.cwd(), 'apps/cliente/src/auth');

function authSources(): string {
  return readdirSync(AUTH_DIR)
    .filter((name) => name.endsWith('.ts'))
    .map((name) => readFileSync(path.join(AUTH_DIR, name), 'utf8'))
    .join('\n');
}

describe('auth-flows — invariantes de sessão e fronteira (RF-10/NFR-01/NFR-02)', () => {
  it('whenScryptAndRefreshInspected_thenFrozenParametersRemain', () => {
    // Q-02: a fonte única do hasher e do hash de refresh é libs/security; o
    // app cliente mantém só a fachada e a persistência (sem duplicar formato).
    const hasher = readFileSync(
      path.resolve(process.cwd(), 'libs/security/src/password-hasher.ts'),
      'utf8',
    );
    expect(hasher).toContain('const LN = 17');
    expect(hasher).toContain('const R = 8');
    expect(hasher).toContain('const P = 1');
    expect(hasher).toContain('256 * 1024 * 1024');
    const refreshPrimitives = readFileSync(
      path.resolve(process.cwd(), 'libs/security/src/refresh-token.ts'),
      'utf8',
    );
    expect(refreshPrimitives).toContain("createHash('sha256')");
    const refresh = readFileSync(path.join(AUTH_DIR, 'refresh-service.ts'), 'utf8');
    expect(refresh).toContain('@security/refresh-token');
    expect(refresh).toContain('revokeFamily');
    expect(refresh).toContain('revokeAllFamiliesForSub');
  });

  it('whenAuthEdgeScanned_thenNoSupabaseAuthOwnerInPayloadOrTokenInLog', () => {
    const sources = authSources();
    expect(sources).not.toContain('supabase.auth');
    expect(sources).not.toContain('supabase.functions');
    expect(sources).not.toContain('auth.uid()');
    expect(sources).not.toContain('tenant_id');
    const logger = readFileSync(path.join(AUTH_DIR, 'security-logger.ts'), 'utf8');
    // Payload fechado: chaves fixas, nenhum campo livre para valor sensível.
    expect(logger).toMatch(/readonly event: SecurityEvent/);
    expect(logger).toMatch(/readonly correlationId: string/);
    expect(logger).toMatch(/readonly reason: SecurityReason/);
    expect(logger).not.toMatch(/\[key: string\]|Record<string, unknown>/);
  });

  it('whenFlowRoutesRegistered_thenAllSixAreInAuthModule', () => {
    const module = readFileSync(path.join(AUTH_DIR, 'auth.module.ts'), 'utf8');
    expect(module).toContain('AuthFlowsPublicController');
    expect(module).toContain('AuthFlowsProtectedController');
    expect(module).toContain('INVITE_RESOLVER');
    expect(module).toContain('DELIVERY_PORT');
  });

  it('whenCorsAndCookieFlagsInspected_thenNoWildcardOriginAndSecureInProduction', () => {
    const main = readFileSync(path.resolve(process.cwd(), 'apps/cliente/src/main.ts'), 'utf8');
    expect(main).not.toContain('origin: true');
    expect(main).toContain('http://localhost:5173');
    expect(main).toContain('credentials: true');
    const controller = readFileSync(path.join(AUTH_DIR, 'auth-flows.controller.ts'), 'utf8');
    expect(controller).toContain("NODE_ENV === 'production'");
    expect(controller).toContain('; Secure');
  });

  it('whenScopeDiffScanned_thenForbiddenPathsAreUntouched', () => {
    const diff = execFileSync('git', ['diff', '--name-only', 'HEAD', '--'], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    const lines = diff.split('\n').map((line) => line.trim()).filter(Boolean);
    // Cutover declarado da fatia control-plane-auth-nest (RF-10/RF-11): só os
    // paths da allow-list explícita de `internal/**` podem mudar; qualquer
    // outro path de internal continua proibido (asserção preservada).
    const internalCutover = new Set<string>(INTERNAL_MIGRATED_PATHS);
    expect(
      lines.some(
        (line) => line.startsWith('frontend/src/internal/') && !internalCutover.has(line),
      ),
    ).toBe(false);
    expect(lines.some((line) => /migrations\/00[1-9]_|migrations\/010_/.test(line))).toBe(false);
    expect(lines.some((line) => line.startsWith('.spec/') || line.startsWith('.agents/'))).toBe(false);
  });
});
