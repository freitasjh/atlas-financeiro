import { describe, expect, it } from 'vitest';
import {
  assertInvoiceTransition,
  assertSafeCents,
  routeInvoiceCycle,
  splitInstallmentsExact,
  todayLocalISO,
} from '../src/cards/cards.formulas';

/**
 * NFR-01/RN01..RN03 — fórmulas puras do domínio `cards`: cêntimos inteiros,
 * dia civil local, roteamento por ciclo e divisão exata com resto na 1ª.
 */
describe('NFR-01 — fórmulas puras', () => {
  it('whenTodayLocalIsoIsCalled_thenUsesCivilDateNotUtcSerialization', () => {
    const date = new Date(2026, 11, 5, 23, 30, 0);
    expect(todayLocalISO(date)).toBe('2026-12-05');
  });

  it('whenCentsAreSafeIntegers_thenAcceptedOtherwiseFailHigh', () => {
    expect(assertSafeCents(100)).toBe(100);
    expect(() => assertSafeCents(Number.MAX_SAFE_INTEGER + 1)).toThrow(/inteiro/);
    expect(() => assertSafeCents(10.5)).toThrow(/inteiro/);
    expect(() => assertSafeCents(Number.NaN)).toThrow(/inteiro/);
  });

  it('whenInstallmentsAreSplit_thenRemainderGoesToFirstAndSumIsExact', () => {
    expect(splitInstallmentsExact(100, 3)).toEqual([34, 33, 33]);
    expect(splitInstallmentsExact(10000, 3)).toEqual([3334, 3333, 3333]);
    expect(splitInstallmentsExact(0, 3)).toEqual([0, 0, 0]);
    expect(splitInstallmentsExact(10, 24)).toHaveLength(24);
    expect(splitInstallmentsExact(10, 24).reduce((a, b) => a + b, 0)).toBe(10);
    expect(() => splitInstallmentsExact(10, 1)).toThrow(/parcelas/);
  });

  it('whenPurchaseHappensOnClosingDay_thenNextCycleIsChosen', () => {
    expect(routeInvoiceCycle('2026-12-01', 10, 17)).toEqual({
      periodStart: '2026-11-11',
      periodEnd: '2026-12-10',
      dueDate: '2026-12-17',
    });
    expect(routeInvoiceCycle('2026-12-10', 10, 17)).toEqual({
      periodStart: '2026-12-11',
      periodEnd: '2027-01-10',
      dueDate: '2027-01-17',
    });
  });

  it('whenStatusTransitionsAreChecked_thenOnlyFrozenPairsAreAllowed', () => {
    expect(assertInvoiceTransition('open', 'paid')).toBe('paid');
    expect(assertInvoiceTransition('closed', 'paid')).toBe('paid');
    expect(assertInvoiceTransition('closed', 'open')).toBe('open');
    expect(() => assertInvoiceTransition('paid', 'closed')).toThrow(/invoice-paid-locked/);
    expect(() => assertInvoiceTransition('open', 'closed')).toThrow(/invoice-status-locked/);
  });
});
