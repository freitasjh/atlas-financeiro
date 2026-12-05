import { describe, expect, it } from 'vitest';
import { transactionItem } from '../index';

/** v1 aditivo: item de leitura expõe o vínculo de fatura/parcela sem mudar requests. */
const BASE = {
  id: '3f2504e0-4f89-41d3-9a0c-0305e82c3301',
  accountId: '11111111-2222-4333-8444-555555555555',
  categoryId: null,
  installmentPlanId: null,
  amountCents: 100,
  type: 'expense',
  description: 'Compra',
  date: '2026-12-05',
  isTransfer: false,
  reconciled: false,
  status: 'posted',
};

describe('transactionItem — vínculo de fatura e parcela', () => {
  it('whenTransactionHasNoInvoice_thenBothLinkFieldsAreNull', () => {
    const parsed = transactionItem.parse({ ...BASE, invoiceId: null, installmentNumber: null });
    expect(parsed.invoiceId).toBeNull();
    expect(parsed.installmentNumber).toBeNull();
  });

  it('whenTransactionBelongsToInvoice_thenUuidAndPositiveOrdinalAreAccepted', () => {
    const invoiceId = 'aaaaaaaa-2222-4333-8444-555555555555';
    const parsed = transactionItem.parse({ ...BASE, invoiceId, installmentNumber: 3 });
    expect(parsed).toMatchObject({ invoiceId, installmentNumber: 3 });
  });

  it('whenLinkFieldsAreMissingOrMalformed_thenStrictObjectRejects', () => {
    expect(transactionItem.safeParse(BASE).success).toBe(false);
    expect(
      transactionItem.safeParse({
        ...BASE,
        invoiceId: null,
        installmentNumber: null,
        user_id: 'outro-dono',
      }).success,
    ).toBe(false);
    expect(
      transactionItem.safeParse({ ...BASE, invoiceId: null, installmentNumber: 0 }).success,
    ).toBe(false);
    expect(
      transactionItem.safeParse({ ...BASE, invoiceId: 'nao-uuid', installmentNumber: null })
        .success,
    ).toBe(false);
    expect(
      transactionItem.safeParse({ ...BASE, invoiceId: null, installmentNumber: 1.5 }).success,
    ).toBe(false);
  });
});
