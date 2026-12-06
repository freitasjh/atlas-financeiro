import { describe, expect, it } from 'vitest';
import {
  budgetConflictEnvelope,
  budgetEnvelope,
  budgetListItem,
  budgetListEnvelope,
  createBudgetRequest,
  listBudgetsQuery,
  updateBudgetRequest,
} from '@shared/v1';

const ID = '00000000-0000-4000-8000-000000000001';
const CATEGORY = '00000000-0000-4000-8000-000000000002';

/**
 * RF-02 — acréscimo aditivo ao v1. Um único envelope de leitura com
 * `spentCents`; dono e valor gasto nunca entram no request.
 */
describe('RF-02 — contrato v1 aditivo de budgets', () => {
  it('whenValidEnvelopesParsed_thenSpentCentsIsEmbeddedInSingleListEnvelope', () => {
    const list = budgetListEnvelope.parse({
      version: 'v1',
      data: [
        {
          id: ID,
          categoryId: CATEGORY,
          month: '2026-11-01',
          limitCents: 10000,
          spentCents: 8000,
        },
      ],
    });

    expect(list.version).toBe('v1');
    expect(list.data[0]).toEqual({
      id: ID,
      categoryId: CATEGORY,
      month: '2026-11-01',
      limitCents: 10000,
      spentCents: 8000,
    });
    expect(budgetListItem.shape).toHaveProperty('spentCents');
    expect(
      budgetEnvelope.parse({
        version: 'v1',
        data: { id: ID, categoryId: CATEGORY, month: '2026-11-01', limitCents: 10000 },
      }).data,
    ).not.toHaveProperty('spentCents');
  });

  it('whenCreateHasOwnerTenantOrReadOnlyFields_thenStrictObjectRejectsNamingField', () => {
    const base = { categoryId: CATEGORY, month: '2026-11-01', limitCents: 10000 };
    for (const field of ['user_id', 'userId', 'tenant_id', 'spentCents', 'id']) {
      const result = createBudgetRequest.safeParse({ ...base, [field]: ID });
      expect(result.success, `${field} deve ser rejeitado`).toBe(false);
      if (!result.success) {
        expect(result.error.message, `${field} deve ser nomeado`).toContain(field);
      }
    }
    expect(createBudgetRequest.parse(base)).toEqual(base);
  });

  it('whenMonthIsNotFirstDay_thenRejectsNamingMonth', () => {
    for (const month of ['2026-11-05', '2026-13-01', '11/2026', '2026-11-00']) {
      const result = listBudgetsQuery.safeParse({ month });
      expect(result.success, `${month} deve ser rejeitado`).toBe(false);
      if (!result.success) {
        expect(result.error.issues.map((issue) => issue.path.join('.'))).toContain('month');
      }
    }
    expect(listBudgetsQuery.parse({ month: '2026-12-01' })).toEqual({ month: '2026-12-01' });
  });

  it('whenListHasExtraField_thenStrictObjectRejectsNamingField', () => {
    const result = listBudgetsQuery.safeParse({ month: '2026-11-01', user_id: ID });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.message).toContain('user_id');
  });

  it('whenLimitIsZeroNegativeFractionalOrUnsafe_thenRejectsNamingLimitCents', () => {
    for (const limitCents of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
      const result = createBudgetRequest.safeParse({
        categoryId: CATEGORY,
        month: '2026-11-01',
        limitCents,
      });
      expect(result.success, `${limitCents} deve ser rejeitado`).toBe(false);
      if (!result.success) {
        expect(result.error.issues.map((issue) => issue.path.join('.'))).toContain('limitCents');
      }
    }
  });

  it('whenPatchIsEmptyOrCarriesOwner_thenRefineAndStrictObjectReject', () => {
    expect(updateBudgetRequest.safeParse({}).success).toBe(false);
    expect(updateBudgetRequest.safeParse({ user_id: ID }).success).toBe(false);
    expect(updateBudgetRequest.parse({ limitCents: 500 })).toEqual({ limitCents: 500 });
    expect(updateBudgetRequest.parse({ month: '2026-12-01' })).toEqual({ month: '2026-12-01' });
  });

  it('whenConflictEnvelopeParsed_thenErrorIsFixedWithoutPii', () => {
    const parsed = budgetConflictEnvelope.parse({ version: 'v1', error: 'budget-conflict' });
    expect(parsed).toEqual({ version: 'v1', error: 'budget-conflict' });
    expect(Object.keys(parsed)).toEqual(['version', 'error']);
    expect(
      budgetConflictEnvelope.safeParse({ version: 'v1', error: 'budget-already-exists' }).success,
    ).toBe(false);
  });
});
