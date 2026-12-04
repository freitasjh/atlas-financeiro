import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DRAFT,
  FROZEN_BY_HUMANS,
  assertCaptureContext,
  isFrozenByHumans,
  readCategoriesFixture,
  type CategoriesFixture,
} from './categories-golden-support';
import { captureBefore } from './categories-before.capture';

/**
 * RF-06 — estação "antes". A fixture é `draft`: a captura real sob
 * `authenticated` + claim é medida, mas NENHUM PASS de paridade é afirmado até
 * revisão humana (`status: frozen` + `aprovado_por`).
 */
const golden = readCategoriesFixture() as CategoriesFixture;
const DSN = process.env.CATEGORIES_GOLDEN_DSN;

describe('RF-06 — golden "antes" sob authenticated + claim', () => {
  it('whenFixtureRead_thenDraftDeclaresAuthenticatedClaimContext', () => {
    expect(golden).toBeTruthy();
    expect([DRAFT, FROZEN_BY_HUMANS]).toContain(golden.status);
    expect(golden.contexto).toContain('SET LOCAL ROLE authenticated');
    expect(golden.contexto).toContain('request.jwt.claim.sub');
    expect(golden.normalizacao.comparados.sort()).toEqual(['body', 'status']);
    for (const field of ['user_id', 'parent_id', 'icon_code', 'spending_limit_cents', 'created_at']) {
      expect(golden.normalizacao.excluidos[field], `${field} excluído da paridade`).toBeTruthy();
    }
  });

  it('whenFixtureIsDraft_thenNoHumanApprovalAndNoRf06Pass', () => {
    if (golden.status === DRAFT) {
      expect(golden.aprovacao.aprovado_por).toBeNull();
      expect(golden.aprovacao.data).toBeNull();
      expect(golden.aprovacao.pendencia).toContain('draft');
    }
    expect(isFrozenByHumans(golden)).toBe(golden.status === FROZEN_BY_HUMANS);
  });

  it('whenCaptureContextIsPostgresOrBypass_thenAborts', () => {
    expect(() => assertCaptureContext('postgres', true)).toThrow(/SET LOCAL ROLE authenticated/);
    expect(() => assertCaptureContext('authenticated', true)).toThrow(/BYPASSRLS proibida/);
    expect(() => assertCaptureContext('authenticated', false)).not.toThrow();
  });

  it('whenGoldenDsnPresent_thenRecaptureMatchesDraftUnderAuthenticated', async () => {
    if (!DSN) {
      // BLOCKED declarado: sem DSN de teste não há captura. A fixture pode
      // seguir `draft` (contexto medido na última execução válida) ou estar
      // `frozen` por revisão humana — neste caso a aprovação é validada, e
      // `frozen` sem aprovação humana efetiva reprova.
      expect([DRAFT, FROZEN_BY_HUMANS]).toContain(golden.status);
      expect(golden.contexto).toContain('authenticated');
      if (golden.status === FROZEN_BY_HUMANS) {
        expect(isFrozenByHumans(golden)).toBe(true);
        expect(golden.aprovacao.aprovado_por).toBe('humano');
        expect(golden.aprovacao.data).toBe('2026-12-04');
        expect(golden.aprovacao.artefato?.trim()).toBeTruthy();
      } else {
        expect(golden.status).toBe(DRAFT);
        expect(golden.aprovacao.aprovado_por).toBeNull();
        expect(golden.aprovacao.pendencia).toContain('draft');
      }
      return;
    }

    const { context, fixture: captured } = await captureBefore(DSN);
    expect(context.currentUser).toBe('authenticated');
    expect(context.bypassRls).toBe(false);

    const denial = captured.casos['negacao cross-tenant'].antes.body as {
      data: { a_rows: number; b_rows: number; distinct_users: number; update_b: number; delete_b: number };
    };
    expect(denial.data).toMatchObject({
      a_rows: 12,
      b_rows: 0,
      distinct_users: 1,
      update_b: 0,
      delete_b: 0,
    });
    expect(
      (captured.casos['listar próprio'].antes.body as { data: unknown[] }).data,
    ).toHaveLength(12);

    // Consistência do draft: recapturar o legado não altera os casos medidos.
    expect(captured.casos).toEqual(golden.casos);
  });
});
