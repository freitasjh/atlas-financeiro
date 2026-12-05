import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Pool } from 'pg';
import { DashboardService } from '../src/dashboard/dashboard.service';
import { loadB2Env } from './support/b2-gate';
import { seedAccounts, deleteAccounts } from './support/accounts-fixture';
import { namedDbFor } from './support/c2-role';
import { applyClienteMigration } from './support/migrate';
import {
  deleteTransactionsByUsers,
  seedTransactions,
  transactionRow,
} from './support/transactions-fixture';

/**
 * RF-03/RN01/RN04/BG-57 — fórmulas de `0085_dashboard_kpis_rpc.sql:62-131`
 * reimplementadas em Drizzle. Banco real (B2), relógio congelado apenas em
 * `Date` — sem `Thread.sleep`, sem fuso local e sem dado inventado.
 * Prova LOCAL; nenhuma afirmação de isolamento em produção (E2 aberto).
 */
const USER_A = randomUUID();
const USER_B = randomUUID();
const USERS = [USER_A, USER_B];
const EMPTY = randomUUID();
const ACCOUNT_A1 = randomUUID();
const ACCOUNT_A2 = randomUUID();
const ACCOUNT_B = randomUUID();
const CAT_A = '00000000-0000-4000-8000-000000000001';
const CAT_B = '00000000-0000-4000-8000-000000000002';
const CAT_C = '00000000-0000-4000-8000-000000000003';
const CAT_D = '00000000-0000-4000-8000-000000000004';
const CAT_E = '00000000-0000-4000-8000-000000000005';
const CAT_F = '00000000-0000-4000-8000-000000000006';
const SERIES_MONTHS = [
  '2025-04',
  '2025-05',
  '2025-06',
  '2025-07',
  '2025-08',
  '2025-09',
  '2025-10',
  '2025-11',
  '2025-12',
  '2026-01',
  '2026-02',
  '2026-03',
] as const;

let pool: Pool;
let service: DashboardService;

function tx(
  userId: string,
  accountId: string,
  date: string,
  amountCents: number,
  type: 'income' | 'expense',
  categoryId: string | null = null,
  isTransfer = false,
) {
  return transactionRow({ userId, accountId, date, amountCents, type, categoryId, isTransfer });
}

async function seed(): Promise<void> {
  await deleteTransactionsByUsers(pool, USERS);
  await deleteAccounts(pool, USERS);
  await seedAccounts(pool, [
    { userId: USER_A, id: ACCOUNT_A1, name: 'a1', currentBalanceCents: 100000 },
    { userId: USER_A, id: ACCOUNT_A2, name: 'a2', currentBalanceCents: 25000 },
    { userId: USER_B, id: ACCOUNT_B, name: 'b', currentBalanceCents: 999999 },
  ]);
  await seedTransactions(pool, [
    // K2/K3 — transferência fora; direção por `type`, categoria nula permanece.
    tx(USER_A, ACCOUNT_A1, '2026-03-01', 10000, 'expense', CAT_A),
    tx(USER_A, ACCOUNT_A1, '2026-03-15', 5000, 'expense'),
    tx(USER_A, ACCOUNT_A1, '2026-03-31', 2000, 'expense'),
    tx(USER_A, ACCOUNT_A1, '2026-03-10', 30000, 'income'),
    tx(USER_A, ACCOUNT_A2, '2026-03-20', 10000, 'income', CAT_A),
    tx(USER_A, ACCOUNT_A2, '2026-03-20', 77777, 'expense', CAT_B, true),
    // Top 5 do mês — empate em 2000 desempate por categoria ascendente.
    tx(USER_A, ACCOUNT_A1, '2026-03-05', 5000, 'expense', CAT_B),
    tx(USER_A, ACCOUNT_A1, '2026-03-06', 4000, 'expense', CAT_C),
    tx(USER_A, ACCOUNT_A1, '2026-03-07', 2000, 'expense', CAT_D),
    tx(USER_A, ACCOUNT_A1, '2026-03-08', 2000, 'expense', CAT_E),
    tx(USER_A, ACCOUNT_A1, '2026-03-09', 2000, 'expense', CAT_F),
    // MTD anterior com clamp a 2026-02-28.
    tx(USER_A, ACCOUNT_A1, '2026-02-10', 9000, 'expense', CAT_A),
    tx(USER_A, ACCOUNT_A1, '2026-02-28', 11000, 'income', CAT_A),
    // K5 — janela aberta à esquerda; sem filtro `is_transfer`.
    tx(USER_A, ACCOUNT_A1, '2026-04-01', 50000, 'income', CAT_A, true),
    tx(USER_A, ACCOUNT_A1, '2026-04-15', 20000, 'expense', CAT_A),
    tx(USER_A, ACCOUNT_A1, '2026-04-30', 7000, 'income'),
    tx(USER_A, ACCOUNT_A1, '2026-05-01', 999999, 'income'),
    // Série de 12 meses — mês vazio em zero e transferência fora.
    tx(USER_A, ACCOUNT_A1, '2025-04-10', 1000, 'income', CAT_A),
    tx(USER_A, ACCOUNT_A1, '2025-04-11', 200, 'expense', CAT_A),
    tx(USER_A, ACCOUNT_A1, '2026-01-10', 300, 'expense', CAT_A, true),
    // Outro dono — nunca pode aparecer nas agregações de A.
    tx(USER_B, ACCOUNT_B, '2026-03-05', 123456, 'expense', CAT_A),
    tx(USER_B, ACCOUNT_B, '2026-03-06', 654321, 'income', CAT_A),
    tx(USER_B, ACCOUNT_B, '2026-04-02', 111, 'income'),
  ]);
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-03-31T12:00:00Z'));
  const env = loadB2Env();
  expect(env.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
  pool = new Pool({ connectionString: env.CLIENTE_DATABASE_URL });
  await applyClienteMigration(pool);
  service = new DashboardService(namedDbFor(pool).db as never);
});

beforeEach(seed);

afterAll(async () => {
  if (pool) {
    await deleteTransactionsByUsers(pool, USERS);
    await deleteAccounts(pool, USERS);
    await pool.end();
  }
  vi.useRealTimers();
});

describe('RF-03 — K1/K2/K3/K5, MTD, séries e tops em banco real', () => {
  it('whenTwoAccountsAreOwned_thenK1IsTheirExactSum', async () => {
    const result = await service.getKpis(USER_A);
    expect(result.month).toBe('2026-03-01');
    expect(result.as_of).toBe('2026-03-31');
    expect(result.k1_liquidity_cents).toBe(125000);
    expect(Number.isSafeInteger(result.k1_liquidity_cents)).toBe(true);
  });

  it('whenTransfersAndNullCategoryExist_thenK2K3FollowType', async () => {
    const result = await service.getKpis(USER_A);
    expect(result.k2_realized_expense_cents).toBe(32000);
    expect(result.k3_realized_income_cents).toBe(40000);
    expect(result.mtd_current).toEqual({
      from: '2026-03-01',
      to: '2026-03-31',
      k2_realized_expense_cents: 32000,
      k3_realized_income_cents: 40000,
    });
  });

  it('whenFutureWindowIsEvaluated_thenAsOfIsOpenAndTransfersAreIncluded', async () => {
    const result = await service.getKpis(USER_A);
    // 125000 + (50000 transferida + 7000) − 20000 = 162000; sem dedução de faturas.
    expect(result.k5_projected_balance_cents).toBe(162000);
    expect(result.k5_projected_balance_cents).toBe(
      result.k1_liquidity_cents + 57000 - 20000,
    );
  });

  it('whenAsOfIsLastDayOfMarch_thenPreviousMonthIsClampedToFebruary28', async () => {
    const result = await service.getKpis(USER_A);
    expect(result.mtd_previous).toEqual({
      from: '2026-02-01',
      to: '2026-02-28',
      k2_realized_expense_cents: 9000,
      k3_realized_income_cents: 11000,
    });
  });

  it('whenSeriesAreBuilt_thenTwelveMonthsAreReturnedWithZerosAndNoTransfers', async () => {
    const result = await service.getKpis(USER_A);
    expect(result.monthlySeries).toHaveLength(12);
    expect(result.monthlySeries.map((point) => point.month)).toEqual([...SERIES_MONTHS]);
    const byMonth = new Map(result.monthlySeries.map((point) => [point.month, point]));
    expect(byMonth.get('2025-04')).toEqual({
      month: '2025-04',
      incomeCents: 1000,
      expenseCents: 200,
    });
    expect(byMonth.get('2025-05')).toEqual({
      month: '2025-05',
      incomeCents: 0,
      expenseCents: 0,
    });
    expect(byMonth.get('2026-01')).toEqual({
      month: '2026-01',
      incomeCents: 0,
      expenseCents: 0,
    });
    expect(byMonth.get('2026-02')).toEqual({
      month: '2026-02',
      incomeCents: 11000,
      expenseCents: 9000,
    });
    expect(byMonth.get('2026-03')).toEqual({
      month: '2026-03',
      incomeCents: 40000,
      expenseCents: 32000,
    });
  });

  it('whenExpensesTie_thenTopFiveUseExplicitNullBucketAndDeterministicId', async () => {
    const result = await service.getKpis(USER_A);
    expect(result.topCategories).toHaveLength(5);
    expect(result.topCategories).toEqual([
      { categoryId: CAT_A, totalCents: 10000 },
      { categoryId: null, totalCents: 7000 },
      { categoryId: CAT_B, totalCents: 5000 },
      { categoryId: CAT_C, totalCents: 4000 },
      { categoryId: CAT_D, totalCents: 2000 },
    ]);
  });

  it('whenTwoOwnersExist_thenEachEnvelopeContainsOnlyItsOwnValues', async () => {
    const a = await service.getKpis(USER_A);
    const b = await service.getKpis(USER_B);
    expect(b.k1_liquidity_cents).toBe(999999);
    expect(b.k2_realized_expense_cents).toBe(123456);
    expect(b.k3_realized_income_cents).toBe(654321);
    expect(b.k5_projected_balance_cents).toBe(999999 + 111);
    expect(JSON.stringify(a)).not.toContain('123456');
    expect(JSON.stringify(a)).not.toContain('654321');
    expect(JSON.stringify(b)).not.toContain('32000');
    expect(a.hasAnyData).toBe(true);
    expect(b.hasAnyData).toBe(true);
  });

  it('whenOwnerHasNoRows_thenZerosAreReturnedWithHasAnyDataFalse', async () => {
    const result = await service.getKpis(EMPTY);
    expect(result.hasAnyData).toBe(false);
    expect(result.k1_liquidity_cents).toBe(0);
    expect(result.k2_realized_expense_cents).toBe(0);
    expect(result.k3_realized_income_cents).toBe(0);
    expect(result.k5_projected_balance_cents).toBe(0);
    expect(result.monthlySeries.every((point) => point.expenseCents === 0)).toBe(true);
    expect(result.topCategories).toEqual([]);
  });

  it('whenBigintSumExceedsSafeInteger_thenItFailsClosedWithoutRounding', () => {
    expect(() => service.centsFromDatabase('9007199254740993')).toThrow(/inteira segura/);
    expect(service.centsFromDatabase('123456')).toBe(123456);
    expect(service.centsFromDatabase(0)).toBe(0);
  });
});
