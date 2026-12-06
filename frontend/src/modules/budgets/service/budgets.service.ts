// budgets-nest RF-06 — fachada de assinaturas congeladas sobre budgets.http.
// O envelope v1 único responde tetos e gasto; o Map é derivado na mesma
// passada, sem endpoint extra e sem recálculo de dinheiro no frontend.
import type { BudgetItem } from '@/contract/v1'
import { MONTH_RE, type BudgetInput, type BudgetPatchInput } from '../model/budget'
import {
  createBudgetHttp,
  deleteBudgetHttp,
  listBudgetsHttp,
  updateBudgetHttp,
} from './budgets.http'

export {
  BudgetAlreadyExistsError,
  BudgetFieldError,
} from './budgets.http'

/** Projeção legada consumida pelo adapter/store; espelho exato da Row. */
export interface BudgetRow {
  id: string
  user_id: string
  category_id: string
  month: string
  limit_cents: number
  tenant_id: string | null
  created_at: string
  updated_at: string
}

interface Snapshot {
  rows: BudgetRow[]
  spending: Map<string, number>
}

// SOMENTE in-flight: listBudgets e spendingByCategory compartilham a MESMA GET
// enquanto ela está no ar. Promessa resolvida sai no finally — nunca reutilizar
// snapshot de outro dono/token na mesma aba (troca de login sem reload).
let snapshots = new Map<string, Promise<Snapshot>>()

/** `user_id` é sentinela; dono real fica só no token da borda Nest. */
function toRow(item: BudgetItem): BudgetRow {
  return {
    id: item.id,
    user_id: '',
    tenant_id: null,
    category_id: item.categoryId,
    month: item.month,
    limit_cents: item.limitCents,
    created_at: '',
    updated_at: '',
  }
}

function load(month: string): Promise<Snapshot> {
  if (!MONTH_RE.test(month)) throw new Error('invalid-month')
  const cached = snapshots.get(month)
  if (cached) return cached // somente GET em voo
  let pending: Promise<Snapshot>
  pending = listBudgetsHttp(month)
    .then((items) => ({
      rows: items.map(toRow),
      spending: new Map(items.map((item) => [item.categoryId, item.spentCents])),
    }))
    .finally(() => {
      // Compara identidade: write pode ter inserido GET mais nova no mesmo mês.
      if (snapshots.get(month) === pending) snapshots.delete(month)
    })
  snapshots.set(month, pending)
  return pending
}

function invalidate(): void {
  snapshots = new Map()
}

export async function listBudgets(month: string): Promise<BudgetRow[]> {
  return (await load(month)).rows
}

export async function createBudget(input: BudgetInput): Promise<BudgetRow> {
  const item = await createBudgetHttp({
    categoryId: input.category_id,
    month: input.month,
    limitCents: input.limit_cents,
  })
  invalidate()
  return toRow(item)
}

export async function updateBudget(id: string, patch: BudgetPatchInput): Promise<BudgetRow> {
  const body: { month?: string; limitCents?: number } = {}
  if (patch.month !== undefined) body.month = patch.month
  if (patch.limit_cents !== undefined) body.limitCents = patch.limit_cents
  const item = await updateBudgetHttp(id, body)
  invalidate()
  return toRow(item)
}

export async function deleteBudget(id: string): Promise<void> {
  await deleteBudgetHttp(id)
  invalidate()
}

/** Gasto agregado pelo servidor no envelope de leitura — 0 cálculo local. */
export async function spendingByCategory(month: string): Promise<Map<string, number>> {
  return (await load(month)).spending
}
