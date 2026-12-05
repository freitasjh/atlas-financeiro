import { describe, expect, it } from 'vitest';
import {
  dashboardKpisEnvelope,
  dashboardKpisResponse,
  fieldErrorEnvelopeSchema,
  kpiEnvelope,
  kpiResponse,
  kpiSeriesSchema,
  monthlySeriesPointSchema,
} from '@shared/v1';

/**
 * RF-02/RF-04/NFR-01 — contrato v1 aditivo e strictObject. Nomes pedidos na
 * fatia (`kpiEnvelope`/`kpiResponse`) são aliases da interface congelada no
 * ADR (`dashboardKpisEnvelope`/`dashboardKpisResponse`); nenhuma chave é
 * duplicada e nenhum dono entra no payload.
 */
const MONTHS = [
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

const RESPONSE = {
  month: '2026-03-01',
  as_of: '2026-03-31',
  k1_liquidity_cents: 125000,
  k2_realized_expense_cents: 17000,
  k3_realized_income_cents: 40000,
  k5_projected_balance_cents: 162000,
  mtd_current: {
    from: '2026-03-01',
    to: '2026-03-31',
    k2_realized_expense_cents: 17000,
    k3_realized_income_cents: 40000,
  },
  mtd_previous: {
    from: '2026-02-01',
    to: '2026-02-28',
    k2_realized_expense_cents: 9000,
    k3_realized_income_cents: 11000,
  },
  monthlySeries: MONTHS.map((month) => ({ month, incomeCents: 0, expenseCents: 0 })),
  topCategories: [{ categoryId: null, totalCents: 7000 }],
  hasAnyData: true,
};

const ENVELOPE = { version: 'v1', data: RESPONSE };

describe('RF-02 — envelope v1 aditivo, strictObject e aliases de nome', () => {
  it('whenEnvelopeIsParsed_thenFrozenKeysAndAliasesAgree', () => {
    const parsed = dashboardKpisEnvelope.parse(ENVELOPE);
    expect(parsed).toEqual(ENVELOPE);
    expect(Object.keys(parsed.data)).toEqual(Object.keys(RESPONSE));
    expect(parsed.data.monthlySeries).toHaveLength(12);
    expect(Object.keys(parsed.data.monthlySeries[0])).toEqual([
      'month',
      'incomeCents',
      'expenseCents',
    ]);
    expect(Object.keys(parsed.data.mtd_current)).toEqual([
      'from',
      'to',
      'k2_realized_expense_cents',
      'k3_realized_income_cents',
    ]);
    expect(kpiEnvelope).toBe(dashboardKpisEnvelope);
    expect(kpiResponse).toBe(dashboardKpisResponse);
    expect(kpiSeriesSchema).toBe(monthlySeriesPointSchema);
    expect(dashboardKpisResponse.parse(RESPONSE)).toEqual(RESPONSE);
  });

  it('whenOwnerFieldIsAdded_thenStrictObjectNamesIt', () => {
    for (const field of ['user_id', 'userId', 'sub', 'tenant_id']) {
      const result = kpiResponse.safeParse({ ...RESPONSE, [field]: 'x' });
      expect(result.success, field).toBe(false);
      if (!result.success) {
        expect(
          result.error.issues.some(
            (issue) => issue.path.includes(field) || issue.message.includes(field),
          ),
          field,
        ).toBe(true);
      }
    }
  });

  it('whenCentsAreNullFloatOrUnsafe_thenSchemaRejects', () => {
    for (const bad of [null, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
      expect(kpiResponse.safeParse({ ...RESPONSE, k1_liquidity_cents: bad }).success).toBe(false);
    }
    expect(kpiResponse.safeParse({ ...RESPONSE, hasAnyData: 'true' }).success).toBe(false);
    expect(
      kpiResponse.safeParse({
        ...RESPONSE,
        monthlySeries: MONTHS.map((month) => ({ month, incomeCents: 0, expenseCents: 0 })).slice(0, 11),
      }).success,
    ).toBe(false);
  });

  it('whenTopCategoryHasNullBucket_thenItIsAccepted', () => {
    const parsed = kpiResponse.parse({ ...RESPONSE, topCategories: [{ categoryId: null, totalCents: 0 }] });
    expect(parsed.topCategories[0].categoryId).toBeNull();
    expect(fieldErrorEnvelopeSchema.parse({ version: 'v1', field: 'user_id', message: 'erro' }).field).toBe('user_id');
  });

  it('whenForbiddenInvoiceKeyIsInspected_thenItIsAbsentFromContract', () => {
    expect(Object.keys(RESPONSE).join(',')).not.toContain('invoices');
    expect(Object.keys(RESPONSE)).not.toContain('k4_open_invoices_cents');
    const parsed = kpiResponse.parse(RESPONSE) as Record<string, unknown>;
    expect(JSON.stringify(parsed)).not.toContain('open_invoices');
  });
});
