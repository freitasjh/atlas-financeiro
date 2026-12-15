/**
 * control-plane-auth-nest ADR-001 (RF-10/RF-11) — cutover da sessão/MFA do
 * operador em `frontend/src/internal/**`. São os paths reais medidos no diff
 * da fatia (2026-12-06); a allow-list continua explícita, nunca por prefixo.
 */
export const INTERNAL_MIGRATED_PATHS = [
  'frontend/src/internal/data/internal-client-binding.spec.ts',
  'frontend/src/internal/data/internal-client-real-client.spec.ts',
  'frontend/src/internal/data/internal-client.spec.ts',
  'frontend/src/internal/data/internal-client.ts',
  'frontend/src/internal/data/internal-http.spec.ts',
  'frontend/src/internal/data/internal-http.ts',
  'frontend/src/internal/data/internal-token.spec.ts',
  'frontend/src/internal/data/internal-token.ts',
  'frontend/src/internal/data/mfa-recovery-codes.service.ts',
  'frontend/src/internal/data/mfa-recovery-codes.service.spec.ts',
  'frontend/src/internal/data/mfa-recovery-supabase.ts',
  'frontend/src/internal/data/verify-operator.service.ts',
  'frontend/src/internal/data/verify-operator.service.spec.ts',
  'frontend/src/internal/data/operator-runtime.ts',
  'frontend/src/internal/data/__tests__/internal-auth.spec.ts',
  'frontend/src/internal/data/__tests__/mfa-recovery-client.spec.ts',
  'frontend/src/internal/guard/operator-gate.spec.ts',
  'frontend/src/internal/guard/operator-gate.ts',
  'frontend/src/internal/guard/password-change-reverification.spec.tsx',
  'frontend/src/internal/guard/RequireInternalOperator.spec.tsx',
  'frontend/src/internal/guard/use-internal-operator.spec.ts',
  'frontend/src/internal/guard/use-internal-operator.ts',
  'frontend/src/internal/guard/use-operator-revalidation.spec.tsx',
  'frontend/src/internal/guard/use-operator-revalidation.ts',
  'frontend/src/internal/pages/internal-mfa-page.tsx',
  'frontend/src/internal/pages/__tests__/internal-denied-page.spec.tsx',
  'frontend/src/internal/pages/__tests__/internal-mfa-page.spec.tsx',
  'frontend/src/internal/pages/__tests__/internal-telemetry-page.spec.tsx',
  'frontend/src/internal/__tests__/internal-tree-runtime.spec.tsx',
  'frontend/src/internal/__tests__/internal-tree.spec.tsx',
  'frontend/src/internal/__tests__/router-internal.spec.tsx',
] as const;
