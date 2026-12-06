import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * auth-flows-nest ADR-001 — substituta NOMINAL dos guards de cutover antigos.
 *
 * A branch `adr/auth-flows-nest/01-auth-borda` não contém as duas renomeações
 * do cutover budgets (estado real medido em 2026-12-06): frontend/supabase
 * estão intocados. O que existe é a fatia de auth na borda Nest, com DDL
 * aditiva e contrato v1 por acréscimo. Estes paths são a evidência positiva
 * equivalente: nenhum segmento legado é apagado sem substituta nomeada.
 */
export const AUTH_FLOWS_MIGRATED_PATHS = [
  'backend/apps/cliente/src/auth/auth-flow-errors.ts',
  'backend/apps/cliente/src/auth/auth-flows.controller.ts',
  'backend/apps/cliente/src/auth/auth.module.ts',
  'backend/apps/cliente/src/auth/delivery.port.ts',
  'backend/apps/cliente/src/auth/invite-resolver.port.ts',
  'backend/apps/cliente/src/auth/password-change.service.ts',
  'backend/apps/cliente/src/auth/password-hasher.ts',
  'backend/apps/cliente/src/auth/public-auth.controller.ts',
  'backend/apps/cliente/src/auth/refresh-service.ts',
  'backend/apps/cliente/src/auth/recovery.service.ts',
  'backend/apps/cliente/src/auth/signup.service.ts',
  'backend/libs/shared-contracts/src/v1/index.ts',
  'backend/migrations/011_cliente_auth_flows.sql',
  // Cutover frontend auth-flows-nest: telas, clients, ponte do fragmento e
  // specs atualizadas na mesma branch (autorização do orquestrador 2026-12-06).
  'frontend/src/boot/auth-hash-bootstrap.ts',
  'frontend/src/boot/__tests__/auth-hash-bootstrap.spec.ts',
  'frontend/src/components/auth/SignupForm.stories.tsx',
  'frontend/src/components/auth/SignupForm.tsx',
  'frontend/src/components/auth/__tests__/signup-form.spec.tsx',
  'frontend/src/components/shadcn/auth/forgot-password-form.test.tsx',
  'frontend/src/components/shadcn/auth/forgot-password-form.tsx',
  'frontend/src/contract/v1.ts',
  'frontend/src/i18n/messages/en-US.ts',
  'frontend/src/i18n/messages/pt-BR.ts',
  'frontend/src/internal/guard/password-change-reverification.spec.tsx',
  'frontend/src/lib/auth-hash-intent.ts',
  'frontend/src/lib/auth-intent-session.ts',
  'frontend/src/lib/pending-password-setup.ts',
  'frontend/src/lib/__tests__/auth-hash-intent.spec.ts',
  'frontend/src/lib/__tests__/auth-intent-session.spec.ts',
  'frontend/src/lib/__tests__/pending-password-setup.spec.ts',
  'frontend/src/modules/auth/service/auth-flows.http.ts',
  'frontend/src/modules/auth/service/__tests__/auth-flows.http.spec.ts',
  'frontend/src/modules/landing/__tests__/plan-intent-free.spec.ts',
  'frontend/src/pages/ChangePasswordPage.stories.tsx',
  'frontend/src/pages/ChangePasswordPage.tsx',
  'frontend/src/pages/SetPasswordPage.tsx',
  'frontend/src/pages/__tests__/change-password-page.spec.tsx',
  'frontend/src/pages/__tests__/link-expired-page.spec.tsx',
  'frontend/src/pages/__tests__/public-signup.spec.tsx',
  'frontend/src/pages/__tests__/set-password-page-reload-fallback.spec.tsx',
  'frontend/src/pages/__tests__/set-password-page.spec.tsx',
  'frontend/src/router.tsx',
  'frontend/src/routes/guards-super-admin-redirect.spec.tsx',
  'frontend/src/routes/guards.tsx',
  'frontend/src/routes/router-auth-surface.spec.tsx',
  'frontend/src/session/session.ts',
] as const;

/** 12 schemas aditivos do contrato v1 (RF-01); nenhum schema antigo editado. */
export const AUTH_FLOWS_ADDED_SCHEMAS = [
  'authPasswordSchema',
  'loginAuthRequest',
  'signupRequest',
  'recoveryRequest',
  'recoveryAcceptedEnvelope',
  'recoveryIntrospectRequest',
  'recoveryIntrospectEnvelope',
  'passwordIntentEnvelope',
  'passwordSetRequest',
  'passwordChangeRequest',
  'authFlowAckEnvelope',
  'authFlowErrorEnvelope',
] as const;

/** Legado congelado até o cutover: nenhuma deleção sem substituta acima. */
export const AUTH_FLOWS_LEGACY_PATHS = [
  'backend/apps/cliente/src/auth/auth.controller.ts',
  'backend/apps/cliente/src/auth/public-auth.controller.ts',
  'backend/apps/cliente/src/auth/refresh-service.ts',
  'backend/apps/cliente/src/auth/password-hasher.ts',
  'backend/apps/cliente/src/auth/security-logger.ts',
  'frontend/src/lib/pending-password-setup.ts',
  'frontend/src/boot/auth-hash-bootstrap.ts',
] as const;

/**
 * Artefato versionado em `harness/` contém SÓ o placeholder (Q-01). Os links
 * de teste com token são escritos pelo DeliveryPort em `os.tmpdir()` +
 * `mkdtemp`, apontados por `AUTH_FLOWS_SMOKE_DIR`.
 */
export const AUTH_FLOWS_HARNESS_ARTIFACT = 'harness/auth-recovery-links.jsonl';

export function missingAuthFlowsSubstitutes(root: string): string[] {
  return AUTH_FLOWS_MIGRATED_PATHS.filter((relative) => !existsSync(path.join(root, relative)));
}

export function authFlowsSubstitutePresent(root: string): boolean {
  return missingAuthFlowsSubstitutes(root).length === 0;
}

/** Prova positiva equivalente aos cuts anteriores: 0 chamada Supabase nos paths migrados. */
export function authFlowsSupabaseCalls(root: string): string[] {
  const hits: string[] = [];
  for (const relative of AUTH_FLOWS_MIGRATED_PATHS) {
    const absolute = path.join(root, relative);
    if (!existsSync(absolute)) continue;
    const source = readFileSync(absolute, 'utf8');
    if (/supabase\.(auth|functions)\b|@supabase\//.test(source)) hits.push(relative);
  }
  return hits;
}
