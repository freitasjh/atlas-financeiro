import { describe, expect, it } from 'vitest';
import {
  categoryListEnvelope,
  healthEnvelopeSchema,
  meEnvelope,
  ruleItem,
  ruleListEnvelope,
} from '../index';

const CATEGORY_ID = '00000000-0000-4000-8000-0000000000d1';

/**
 * RF-04 / D-05 — contrato v1 aditivo de regras de OFX.
 * `strictObject` em todo payload: campo de dono ou extra é rejeitado
 * NOMEANDO o campo. Nenhum schema existente é editado.
 */
describe('RF-04 — contrato v1 aditivo de rules', () => {
  it('whenRuleItemValid_thenParsesTrimmedKeyword', () => {
    expect(
      ruleItem.parse({
        keyword: '  mercado  ',
        targetCategoryId: CATEGORY_ID,
        priority: 2,
      }),
    ).toEqual({
      keyword: 'mercado',
      targetCategoryId: CATEGORY_ID,
      priority: 2,
    });
    expect(
      ruleItem.parse({ keyword: 'x', targetCategoryId: CATEGORY_ID, priority: -1 }).priority,
    ).toBe(-1);
  });

  it('whenKeywordOutOfBounds_thenRejects', () => {
    for (const keyword of ['', '   ', 'x'.repeat(121)]) {
      expect(
        ruleItem.safeParse({ keyword, targetCategoryId: CATEGORY_ID, priority: 0 }).success,
        `keyword inválida: ${JSON.stringify(keyword)}`,
      ).toBe(false);
    }
    expect(
      ruleItem.safeParse({
        keyword: 'x'.repeat(120),
        targetCategoryId: CATEGORY_ID,
        priority: 0,
      }).success,
    ).toBe(true);
  });

  it('whenTargetCategoryInvalidOrPriorityFloat_thenRejects', () => {
    expect(
      ruleItem.safeParse({ keyword: 'a', targetCategoryId: 'nope', priority: 0 }).success,
    ).toBe(false);
    expect(
      ruleItem.safeParse({ keyword: 'a', targetCategoryId: CATEGORY_ID, priority: 1.5 })
        .success,
    ).toBe(false);
  });

  it('whenOwnerOrExtraField_thenRejectsNamingField', () => {
    for (const forbidden of ['userId', 'user_id', 'sub', 'owner', 'tenant_id', 'role']) {
      const result = ruleItem.safeParse({
        keyword: 'a',
        targetCategoryId: CATEGORY_ID,
        priority: 0,
        [forbidden]: CATEGORY_ID,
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

  it('whenEnvelopeValid_thenStrictAndVersioned', () => {
    const item = { keyword: 'a', targetCategoryId: CATEGORY_ID, priority: 0 };
    expect(ruleListEnvelope.parse({ version: 'v1', data: [item] })).toEqual({
      version: 'v1',
      data: [item],
    });
    expect(ruleListEnvelope.parse({ version: 'v1', data: [] })).toEqual({
      version: 'v1',
      data: [],
    });
    expect(ruleListEnvelope.safeParse({ version: 'v2', data: [] }).success).toBe(false);
    expect(
      ruleListEnvelope.safeParse({ version: 'v1', data: [], extra: 1 }).success,
    ).toBe(false);
    expect(
      ruleListEnvelope.safeParse({ version: 'v1', data: [{ ...item, userId: CATEGORY_ID }] })
        .success,
    ).toBe(false);
  });

  it('whenExistingSchemasReused_thenStillParse', () => {
    expect(
      healthEnvelopeSchema.safeParse({
        version: 'v1',
        data: { status: 'ok', db: 'up', context: 'cliente' },
      }).success,
    ).toBe(true);
    expect(
      meEnvelope.safeParse({
        version: 'v1',
        data: { id: 'u1', email: 'user@example.com', role: 'admin' },
      }).success,
    ).toBe(true);
    expect(categoryListEnvelope.safeParse({ version: 'v1', data: [] }).success).toBe(true);
  });
});
