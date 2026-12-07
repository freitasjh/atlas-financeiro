import { z } from 'zod';

/** Nomes de env congelados (ADR-001 §4 / SPEC §9.4). Valores vêm do ambiente. */
export const envSchema = z
  .strictObject({
    CONTROL_PLANE_DATABASE_URL: z.string().min(1),
    // Legado de 1 chave (D-05); a forma final é o mapa `kid→PEM`.
    CONTROL_PLANE_JWT_SECRET: z.string().min(1).optional(),
    CONTROL_PLANE_JWT_KEYS: z.string().min(1).optional(),
    CONTROL_PLANE_JWT_ACTIVE_KID: z.string().min(1).optional(),
    CONTROL_PLANE_JWT_ISSUER: z.string().min(1),
    CONTROL_PLANE_JWT_AUDIENCE: z.string().min(1),
    // Cifra do segredo TOTP (D-03): mapa `key_id→base64(32 bytes)`.
    CONTROL_PLANE_MFA_KEYS: z.string().min(1).optional(),
    CONTROL_PLANE_MFA_ACTIVE_KEY_ID: z.string().min(1).optional(),
    // TTLs configuráveis: sem número fixado na SPEC.
    CONTROL_PLANE_REFRESH_TTL_SECONDS: z.string().regex(/^\d+$/).optional(),
    CONTROL_PLANE_MFA_CHALLENGE_TTL_SECONDS: z.string().regex(/^\d+$/).optional(),
    // Allowlist de CORS em produção (CSV); ausente = nenhuma origem liberada.
    CONTROL_PLANE_CORS_ORIGINS: z.string().optional(),
  })
  .refine(
    (env) => env.CONTROL_PLANE_JWT_KEYS !== undefined || env.CONTROL_PLANE_JWT_SECRET !== undefined,
    { message: 'chave JWT ausente' },
  );

export type AppEnv = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): AppEnv {
  const forbiddenName = ['DATABASE', '_URL'].join('');
  if (Object.prototype.hasOwnProperty.call(raw, forbiddenName)) {
    throw new Error('URL genérica de banco proibida; nomeie o contexto');
  }
  return envSchema.parse({
    CONTROL_PLANE_DATABASE_URL: raw.CONTROL_PLANE_DATABASE_URL,
    CONTROL_PLANE_JWT_SECRET: raw.CONTROL_PLANE_JWT_SECRET,
    CONTROL_PLANE_JWT_KEYS: raw.CONTROL_PLANE_JWT_KEYS,
    CONTROL_PLANE_JWT_ACTIVE_KID: raw.CONTROL_PLANE_JWT_ACTIVE_KID,
    CONTROL_PLANE_JWT_ISSUER: raw.CONTROL_PLANE_JWT_ISSUER,
    CONTROL_PLANE_JWT_AUDIENCE: raw.CONTROL_PLANE_JWT_AUDIENCE,
    CONTROL_PLANE_MFA_KEYS: raw.CONTROL_PLANE_MFA_KEYS,
    CONTROL_PLANE_MFA_ACTIVE_KEY_ID: raw.CONTROL_PLANE_MFA_ACTIVE_KEY_ID,
    CONTROL_PLANE_REFRESH_TTL_SECONDS: raw.CONTROL_PLANE_REFRESH_TTL_SECONDS,
    CONTROL_PLANE_MFA_CHALLENGE_TTL_SECONDS: raw.CONTROL_PLANE_MFA_CHALLENGE_TTL_SECONDS,
    CONTROL_PLANE_CORS_ORIGINS: raw.CONTROL_PLANE_CORS_ORIGINS,
  });
}
