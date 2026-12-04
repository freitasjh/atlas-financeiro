import { describe, expect, it } from 'vitest';
import {
  categoryEnvelope,
  categoryInUseEnvelope,
  categoryListEnvelope,
  categoryResponse,
  categoryTypeSchema,
  categoryUsageEnvelope,
  createCategoryRequest,
  fieldErrorEnvelopeSchema,
  healthEnvelopeSchema,
  setDefaultAccountRequest,
  updateCategoryRequest,
} from '../index';

const CATEGORY_ID = '00000000-0000-4000-8000-0000000000c1';

/**
 * RF-03 / RF-10 — contrato v1 aditivo de `categories`.
 * `strictObject` em todo payload: campo extra é rejeitado NOMEANDO o campo.
 * Nenhum schema existente é editado (imutabilidade coberta também em
 * `immutability.spec.ts`).
 */
describe('RF-03 — contrato v1 aditivo de categories', () => {
  it('whenCategoryTypeIsIncomeOrExpense_thenParsesAndRejectsOther', () => {
    expect(categoryTypeSchema.parse('income')).toBe('income');
    expect(categoryTypeSchema.parse('expense')).toBe('expense');
    expect(categoryTypeSchema.safeParse('transfer').success).toBe(false);
  });

  it('whenResponseIsValid_thenKeepsOnlyContractFields', () => {
    const parsed = categoryResponse.parse({
      id: CATEGORY_ID,
      name: '  Alimentação  ',
      type: 'expense',
      color: null,
      usageCount: 0,
    });

    expect(parsed).toEqual({
      id: CATEGORY_ID,
      name: 'Alimentação',
      type: 'expense',
      color: null,
      usageCount: 0,
    });
    expect(Object.keys(parsed).sort()).toEqual(['color', 'id', 'name', 'type', 'usageCount']);
  });

  it('whenResponseHasUsageCountNegativeOrExtraField_thenRejects', () => {
    expect(
      categoryResponse.safeParse({
        id: CATEGORY_ID,
        name: 'A',
        type: 'expense',
        color: null,
        usageCount: -1,
      }).success,
    ).toBe(false);

    const extra = categoryResponse.safeParse({
      id: CATEGORY_ID,
      name: 'A',
      type: 'expense',
      color: null,
      usageCount: 0,
      user_id: CATEGORY_ID,
    });
    expect(extra.success).toBe(false);
    if (!extra.success) expect(extra.error.message).toContain('user_id');
  });

  it('whenCreateRequestValid_thenColorIsOptionalAndNullish', () => {
    expect(
      createCategoryRequest.parse({ name: 'Lazer', type: 'expense', color: 'ff0808' }),
    ).toEqual({ name: 'Lazer', type: 'expense', color: 'ff0808' });
    expect(createCategoryRequest.parse({ name: 'Lazer', type: 'expense' })).toEqual({
      name: 'Lazer',
      type: 'expense',
    });
    expect(
      createCategoryRequest.parse({ name: 'Lazer', type: 'expense', color: null }),
    ).toEqual({ name: 'Lazer', type: 'expense', color: null });
  });

  it('whenCreateRequestCarriesOwnerOrTenant_thenRejectsNamingField', () => {
    for (const forbidden of ['user_id', 'tenant_id', 'parent_id', 'is_system']) {
      const result = createCategoryRequest.safeParse({
        name: 'Lazer',
        type: 'expense',
        [forbidden]: forbidden === 'is_system' ? true : CATEGORY_ID,
      });
      expect(result.success, `${forbidden} deve ser rejeitado`).toBe(false);
      if (!result.success) {
        expect(result.error.message, `${forbidden} deve ser nomeado`).toContain(forbidden);
        expect(
          result.error.issues.some((issue) => issue.code === 'unrecognized_keys'),
        ).toBe(true);
      }
    }
  });

  it('whenCreateRequestInvalidBounds_thenRejects', () => {
    expect(createCategoryRequest.safeParse({ name: '', type: 'expense' }).success).toBe(false);
    expect(
      createCategoryRequest.safeParse({ name: 'x'.repeat(121), type: 'expense' }).success,
    ).toBe(false);
    expect(
      createCategoryRequest.safeParse({ name: 'A', type: 'expense', color: 'x'.repeat(33) })
        .success,
    ).toBe(false);
    expect(createCategoryRequest.safeParse({ name: 'A', type: 'other' }).success).toBe(false);
  });

  it('whenUpdateRequestPartial_thenAcceptsOnlyProvidedFields', () => {
    expect(updateCategoryRequest.parse({})).toEqual({});
    expect(updateCategoryRequest.parse({ name: 'Novo' })).toEqual({ name: 'Novo' });
    expect(updateCategoryRequest.parse({ color: null })).toEqual({ color: null });
    for (const forbidden of ['user_id', 'tenant_id', 'parent_id', 'is_system']) {
      const result = updateCategoryRequest.safeParse({
        name: 'Novo',
        [forbidden]: CATEGORY_ID,
      });
      expect(result.success, `${forbidden} deve ser rejeitado`).toBe(false);
      if (!result.success) expect(result.error.message).toContain(forbidden);
    }
  });

  it('whenEnvelopesValidated_thenStrictAndVersioned', () => {
    const response = {
      id: CATEGORY_ID,
      name: 'Salário',
      type: 'income',
      color: null,
      usageCount: 2,
    };
    expect(categoryEnvelope.parse({ version: 'v1', data: response })).toEqual({
      version: 'v1',
      data: response,
    });
    expect(categoryListEnvelope.parse({ version: 'v1', data: [response] })).toEqual({
      version: 'v1',
      data: [response],
    });
    expect(categoryUsageEnvelope.parse({ version: 'v1', data: { usageCount: 2 } })).toEqual({
      version: 'v1',
      data: { usageCount: 2 },
    });
    expect(
      categoryEnvelope.safeParse({ version: 'v2', data: response }).success,
    ).toBe(false);
    expect(
      categoryListEnvelope.safeParse({ version: 'v1', data: [response], extra: 1 }).success,
    ).toBe(false);
    expect(
      categoryUsageEnvelope.safeParse({ version: 'v1', data: { usageCount: -1 } }).success,
    ).toBe(false);
  });

  it('whenCategoryInUseEnvelope_thenRequiresPositiveUsageCount', () => {
    expect(
      categoryInUseEnvelope.parse({
        version: 'v1',
        error: 'category-in-use',
        usageCount: 2,
      }),
    ).toEqual({ version: 'v1', error: 'category-in-use', usageCount: 2 });
    expect(
      categoryInUseEnvelope.safeParse({
        version: 'v1',
        error: 'category-in-use',
        usageCount: 0,
      }).success,
    ).toBe(false);
    expect(
      categoryInUseEnvelope.safeParse({
        version: 'v1',
        error: 'other',
        usageCount: 1,
      }).success,
    ).toBe(false);
  });

  it('whenFieldErrorEnvelopeReused_thenExistingContractStillWorks', () => {
    expect(
      fieldErrorEnvelopeSchema.parse({
        version: 'v1',
        field: 'user_id',
        message: 'Unrecognized key: "user_id"',
      }),
    ).toEqual({
      version: 'v1',
      field: 'user_id',
      message: 'Unrecognized key: "user_id"',
    });
    // Aditivo: schemas anteriores continuam intactos.
    expect(
      healthEnvelopeSchema.safeParse({
        version: 'v1',
        data: { status: 'ok', db: 'up', context: 'cliente' },
      }).success,
    ).toBe(true);
    expect(setDefaultAccountRequest.safeParse({ accountId: CATEGORY_ID }).success).toBe(true);
  });
});
