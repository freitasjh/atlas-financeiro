import { z } from 'zod';

/**
 * v1 congelado (ADR-001 §3 / SPEC §9.2).
 * Somente formas de dados — nenhum objeto de infraestrutura é transportado.
 * Mudança incompatível ⇒ novo diretório v2, nunca edição aqui.
 */

export const healthStatusSchema = z.strictObject({
  status: z.enum(['ok', 'degraded']),
  db: z.enum(['up', 'down']),
  context: z.enum(['cliente', 'control-plane']),
});

export const healthEnvelopeSchema = z.strictObject({
  version: z.literal('v1'),
  data: healthStatusSchema,
});

export const fieldErrorEnvelopeSchema = z.strictObject({
  version: z.literal('v1'),
  field: z.string().min(1),
  message: z.string().min(1),
});

export type HealthStatus = z.infer<typeof healthStatusSchema>;
export type HealthEnvelope = z.infer<typeof healthEnvelopeSchema>;
export type FieldErrorEnvelope = z.infer<typeof fieldErrorEnvelopeSchema>;

// AUTH-03: acréscimos v1. Nenhum schema acima é editado; quebra ⇒ v2.
export const loginRequest = z.strictObject({
  email: z.email(),
  password: z.string().min(12),
});

export const refreshRequest = z.strictObject({
  refreshToken: z.string().min(1),
});

const sessionTokensSchema = z.strictObject({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
  expiresIn: z.number().int().positive(),
});

export const loginResponse = z.strictObject({
  version: z.literal('v1'),
  data: sessionTokensSchema,
});

export const refreshResponse = z.strictObject({
  version: z.literal('v1'),
  data: sessionTokensSchema,
});

// Derivado do golden AUTH-01 (admin): zero campo acrescentado, inclusive version.
export const checkResponse = z.strictObject({
  authorized: z.literal(true),
  context: z.literal('cliente'),
  role: z.string().min(1),
});

// ACCOUNTS (ADR-001 RF-02/RF-03): acréscimo aditivo ao v1. O dono NUNCA vem
// do payload — só accountId é aceito. Sucesso = 204 sem corpo (z.void()).
export const setDefaultAccountRequest = z.strictObject({
  accountId: z.uuid(),
});

export const setDefaultAccountResponse = z.void();

// CATEGORIES (ADR-001 RF-03/RF-04/RF-10): acréscimo aditivo ao v1. O dono
// NUNCA vem do payload; `user_id`/`tenant_id`/`parent_id`/`is_system` caem no
// `strictObject` (400 nomeando o campo). Modelo plano: sem `parent_id`.
export const categoryTypeSchema = z.enum(['income', 'expense']);

export const categoryResponse = z.strictObject({
  id: z.uuid(),
  name: z.string().trim().min(1).max(120),
  type: categoryTypeSchema,
  color: z.string().trim().max(32).nullable(),
  usageCount: z.number().int().nonnegative(),
});

export const categoryEnvelope = z.strictObject({
  version: z.literal('v1'),
  data: categoryResponse,
});

export const categoryListEnvelope = z.strictObject({
  version: z.literal('v1'),
  data: z.array(categoryResponse),
});

export const categoryUsageEnvelope = z.strictObject({
  version: z.literal('v1'),
  data: z.strictObject({ usageCount: z.number().int().nonnegative() }),
});

export const createCategoryRequest = z.strictObject({
  name: z.string().trim().min(1).max(120),
  type: categoryTypeSchema,
  color: z.string().trim().max(32).nullish(),
});

export const updateCategoryRequest = z.strictObject({
  name: z.string().trim().min(1).max(120).optional(),
  type: categoryTypeSchema.optional(),
  color: z.string().trim().max(32).nullish().optional(),
});

export const categoryInUseEnvelope = z.strictObject({
  version: z.literal('v1'),
  error: z.literal('category-in-use'),
  usageCount: z.number().int().positive(),
});

export type LoginRequest = z.infer<typeof loginRequest>;
export type RefreshRequest = z.infer<typeof refreshRequest>;
export type LoginResponse = z.infer<typeof loginResponse>;
export type RefreshResponse = z.infer<typeof refreshResponse>;
export type CheckResponse = z.infer<typeof checkResponse>;
export type SetDefaultAccountRequest = z.infer<typeof setDefaultAccountRequest>;
export type SetDefaultAccountResponse = z.infer<typeof setDefaultAccountResponse>;
export type CategoryType = z.infer<typeof categoryTypeSchema>;
export type CategoryResponse = z.infer<typeof categoryResponse>;
export type CategoryEnvelope = z.infer<typeof categoryEnvelope>;
export type CategoryListEnvelope = z.infer<typeof categoryListEnvelope>;
export type CategoryUsageEnvelope = z.infer<typeof categoryUsageEnvelope>;
export type CreateCategoryRequest = z.infer<typeof createCategoryRequest>;
export type UpdateCategoryRequest = z.infer<typeof updateCategoryRequest>;
export type CategoryInUseEnvelope = z.infer<typeof categoryInUseEnvelope>;
