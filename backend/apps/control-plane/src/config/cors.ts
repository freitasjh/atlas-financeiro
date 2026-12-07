/**
 * CORS explícito do control-plane (espelha o padrão do app cliente).
 *
 * Dev: as duas origens locais do Vite. Produção: SOMENTE a allowlist de
 * `CONTROL_PLANE_CORS_ORIGINS` (CSV) — sem env, nenhuma origem é liberada.
 * Nunca `origin: true` nem `*` com `credentials: true`.
 */
export const DEV_CORS_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
] as const;

export function corsOrigins(env: NodeJS.ProcessEnv = process.env): string[] {
  if (env.NODE_ENV === 'production') {
    return (env.CONTROL_PLANE_CORS_ORIGINS ?? '')
      .split(',')
      .map((origin) => origin.trim())
      .filter((origin) => origin.length > 0 && origin !== '*');
  }
  return [...DEV_CORS_ORIGINS];
}

export function corsOptions(env: NodeJS.ProcessEnv = process.env): {
  origin: string[];
  credentials: true;
} {
  return { origin: corsOrigins(env), credentials: true };
}
