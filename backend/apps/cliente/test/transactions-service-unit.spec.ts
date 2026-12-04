import { describe, expect, it } from 'vitest';
import {
  asTransactionType,
  deriveTransactionStatus,
} from '../src/transactions/transactions.service';

/**
 * Espelho de `model/transaction.ts:46-54`: tipo persistido fora do CHECK do
 * banco é corrupção — falha alto, nunca vira `expense` silenciosamente.
 */
describe('transactions service — derivações unitárias', () => {
  it('whenStoredTypeIsUnexpected_thenThrowsInsteadOfGuessingExpense', () => {
    expect(asTransactionType('income')).toBe('income');
    expect(asTransactionType('expense')).toBe('expense');
    expect(() => asTransactionType('transfer')).toThrow(/tipo inválido/);
    expect(() => asTransactionType('')).toThrow(/tipo inválido/);
  });

  it('whenDerivingStatus_thenReconciledWinsOverFutureDate', () => {
    expect(deriveTransactionStatus(true, '2999-01-01', '2026-12-04')).toBe('reconciled');
    expect(deriveTransactionStatus(false, '2999-01-01', '2026-12-04')).toBe('pending');
    expect(deriveTransactionStatus(false, '2026-12-04', '2026-12-04')).toBe('posted');
    expect(deriveTransactionStatus(false, '2026-12-03', '2026-12-04')).toBe('posted');
  });
});
