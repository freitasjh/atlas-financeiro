import { z } from 'zod'

// FE-20 — contas: model puro. RN01: BIGINT cents, int >= 0.
// Saldo derivado via recalc; current_balance NUNCA entra no input.

export const ACCOUNT_TYPES = ['checking', 'savings', 'cash', 'investment', 'wallet', 'physical_cash'] as const

export type AccountType = (typeof ACCOUNT_TYPES)[number]

export const accountSchema = z.strictObject({
  name: z.string().trim().min(1).max(120),
  type: z.enum(ACCOUNT_TYPES),
  initial_balance_cents: z.number().int().nonnegative(),
  color: z.string().trim().max(32).nullish(),
  institution: z.string().trim().max(32).nullish(),
  agency: z.string().trim().max(16).nullish(),
  account_number: z.string().trim().max(32).nullish(),
  account_digit: z.string().trim().max(2).nullish(),
  is_default: z.boolean().optional(),
  connection_status: z.enum(['connected', 'syncing', 'error', 'manual']).optional(),
})

export type AccountInput = z.infer<typeof accountSchema>

// Patch de edição: só colunas editáveis; saldo nunca entra (derivado por recalc).
export const accountUpdateSchema = z.strictObject({
  name: z.string().trim().min(1).max(120),
  type: z.enum(ACCOUNT_TYPES),
  institution: z.string().trim().max(32).nullish(),
  agency: z.string().trim().max(16).nullish(),
  account_number: z.string().trim().max(32).nullish(),
  account_digit: z.string().trim().max(2).nullish(),
})

export type AccountPatchInput = z.infer<typeof accountUpdateSchema>

// BG-55 — hoje local YYYY-MM-DD (default do filtro de saldo; Agendada = date > hoje).
export function todayLocalISO(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

// DX-01 — reexporta o formatador canônico (sem implementação própria).
export { formatCentsBRL } from '@/lib/utils'
