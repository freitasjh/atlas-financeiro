import { describe, expect, it } from 'vitest';
import {
  listTransactionsQuery,
  transactionItem,
  transactionListEnvelope,
  transactionUsageEnvelope,
  transactionsUsageQuery,
} from '../index';

/**
 * RF-04 — schemas `v1` aditivos e `strictObject`: campo desconhecido (inclusive
 * o dono) falha; defaults e limites de paginação são do contrato, não do handler.
 */
describe('RF-04 — contrato v1 de transactions', () => {
  it('whenQueryIsEmpty_thenDefaultsAreOneAndFifty', () => {
    expect(listTransactionsQuery.parse({})).toEqual({ page: 1, pageSize: 50 });
  });

  it('whenOwnerComesInPayload_thenRejectedByStrictObject', () => {
    for (const key of ['user_id', 'userId', 'tenant_id']) {
      const result = listTransactionsQuery.safeParse({ [key]: 'x' });
      expect(result.success, key).toBe(false);
    }
  });

  it('whenPageIsZeroOrPageSizeAboveHundred_thenRejected', () => {
    expect(listTransactionsQuery.safeParse({ page: 0 }).success).toBe(false);
    expect(listTransactionsQuery.safeParse({ pageSize: 101 }).success).toBe(false);
    expect(listTransactionsQuery.safeParse({ pageSize: 0 }).success).toBe(false);
  });

  it('whenDatesAreNotIsoDates_thenRejected', () => {
    expect(listTransactionsQuery.safeParse({ from: '2026-13-01' }).success).toBe(false);
    expect(listTransactionsQuery.safeParse({ to: '01/02/2026' }).success).toBe(false);
    expect(listTransactionsQuery.safeParse({ from: '2026-02-01', to: '2026-01-01' }).success).toBe(
      true,
    );
  });

  it('whenItemIsComplete_thenParsesAndKeepsNullCategory', () => {
    const item = {
      id: '11111111-1111-4111-8111-111111111111',
      accountId: '22222222-2222-4222-8222-222222222222',
      categoryId: null,
      installmentPlanId: null,
      invoiceId: null,
      installmentNumber: null,
      amountCents: 12_34,
      type: 'expense',
      description: '',
      date: '2026-01-02',
      isTransfer: false,
      reconciled: true,
      status: 'reconciled',
    };
    expect(transactionItem.parse(item)).toEqual(item);
    expect(transactionItem.safeParse({ ...item, amountCents: -1 }).success).toBe(false);
    expect(transactionItem.safeParse({ ...item, status: 'transfer' }).success).toBe(false);
  });

  it('whenEnvelopesCarryUnknownKeys_thenRejected', () => {
    const data = {
      items: [],
      total: 0,
      page: 1,
      pageSize: 50,
    };
    expect(transactionListEnvelope.parse({ version: 'v1', data })).toEqual({
      version: 'v1',
      data,
    });
    expect(
      transactionListEnvelope.safeParse({ version: 'v1', data: { ...data, extra: 1 } }).success,
    ).toBe(false);
    expect(
      transactionUsageEnvelope.safeParse({
        version: 'v1',
        data: { usage: [{ categoryId: randomUuid(), usageCount: 0 }] },
      }).success,
    ).toBe(true);
  });

  it('whenUsageQueryIsAbsentOrEmpty_thenRejected', () => {
    expect(transactionsUsageQuery.safeParse({}).success).toBe(false);
    expect(transactionsUsageQuery.safeParse({ categoryIds: '' }).success).toBe(false);
    expect(transactionsUsageQuery.safeParse({ categoryIds: 'x' }).success).toBe(true);
  });
});

function randomUuid(): string {
  return '33333333-3333-4333-8333-333333333333';
}
