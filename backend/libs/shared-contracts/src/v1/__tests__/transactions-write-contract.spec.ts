import { describe, expect, it } from 'vitest';
import {
  createTransactionRequest,
  setTransactionReconciledRequest,
  transactionEnvelope,
  transactionWriteConflictEnvelope,
  updateTransactionRequest,
} from '../index';

/**
 * RF-07 — contrato `v1` ADITIVO para escrita de `transactions`: `strictObject`
 * rejeita dono/transferência/fatura/plano/`reconciled` no create/update;
 * `PATCH` vazio falha nomeando `body`; o conflito é um envelope fechado.
 */
const ACCOUNT = '11111111-1111-4111-8111-111111111111';
const CATEGORY = '22222222-2222-4222-8222-222222222222';

const CREATE = {
  accountId: ACCOUNT,
  categoryId: CATEGORY,
  amountCents: 100,
  type: 'expense' as const,
  description: 'mercado',
  date: '2026-01-02',
};

function rejectedField(schema: { safeParse: (value: unknown) => any }, value: unknown): string {
  const result = schema.safeParse(value);
  expect(result.success).toBe(false);
  const issue = result.error.issues[0] as { path?: PropertyKey[]; message?: string } | undefined;
  const path = issue?.path?.[0];
  if (path !== undefined) return String(path);
  const key = /Unrecognized keys?: "([^"]+)"/.exec(String(issue?.message ?? ''));
  return key?.[1] ?? '';
}

describe('RF-07 — contrato v1 de escrita de transactions', () => {
  it('whenCreateIsValid_thenParsedTrimmedAndCategoryMayBeNull', () => {
    expect(createTransactionRequest.parse(CREATE)).toEqual({
      ...CREATE,
      description: 'mercado',
    });
    expect(createTransactionRequest.safeParse({ ...CREATE, categoryId: null }).success).toBe(true);
    expect(createTransactionRequest.safeParse({ ...CREATE, description: undefined }).success).toBe(
      true,
    );
  });

  it('whenForbiddenOrUnknownFieldComesInCreate_thenRejectedNamingIt', () => {
    for (const key of [
      'user_id',
      'userId',
      'tenant_id',
      'isTransfer',
      'transferDestinationAccountId',
      'splitGroupId',
      'invoiceId',
      'installmentPlanId',
      'reconciled',
    ]) {
      expect(rejectedField(createTransactionRequest, { ...CREATE, [key]: 'x' }), key).toBe(key);
    }
  });

  it('whenCreateAmountIsNegativeOrDateIsNotIso_thenRejected', () => {
    expect(rejectedField(createTransactionRequest, { ...CREATE, amountCents: -1 })).toBe(
      'amountCents',
    );
    expect(rejectedField(createTransactionRequest, { ...CREATE, date: '02/01/2026' })).toBe('date');
    // Limite do contrato: acima de 2^53 exige `v2` (bigint fora do number).
    expect(
      createTransactionRequest.safeParse({ ...CREATE, amountCents: Number.MAX_SAFE_INTEGER })
        .success,
    ).toBe(true);
    expect(
      createTransactionRequest.safeParse({ ...CREATE, amountCents: Number.MAX_SAFE_INTEGER + 1 })
        .success,
    ).toBe(false);
  });

  it('whenUpdateIsEmpty_thenRejectedNamingBody', () => {
    const result = updateTransactionRequest.safeParse({});
    expect(result.success).toBe(false);
    expect(result.success ? [] : result.error.issues[0]?.path).toEqual(['body']);
  });

  it('whenUpdateClearsCategoryOrChangesOneField_thenAccepted', () => {
    expect(updateTransactionRequest.safeParse({ categoryId: null })).toMatchObject({
      success: true,
    });
    expect(updateTransactionRequest.safeParse({ amountCents: 5 })).toMatchObject({ success: true });
  });

  it('whenUpdateAmountExceedsSafeInteger_thenRejected', () => {
    expect(
      updateTransactionRequest.safeParse({ amountCents: Number.MAX_SAFE_INTEGER }).success,
    ).toBe(true);
    expect(
      updateTransactionRequest.safeParse({ amountCents: Number.MAX_SAFE_INTEGER + 1 }).success,
    ).toBe(false);
  });

  it('whenForbiddenFieldComesInUpdate_thenRejectedNamingIt', () => {
    for (const key of ['reconciled', 'isTransfer', 'invoiceId', 'tenant_id']) {
      expect(rejectedField(updateTransactionRequest, { [key]: 'x' }), key).toBe(key);
    }
  });

  it('whenReconciledRequestIsNotBoolean_thenRejected', () => {
    expect(setTransactionReconciledRequest.parse({ reconciled: true })).toEqual({ reconciled: true });
    expect(setTransactionReconciledRequest.safeParse({ reconciled: 'true' }).success).toBe(false);
    expect(setTransactionReconciledRequest.safeParse({}).success).toBe(false);
  });

  it('whenEnvelopesCarryUnknownKeys_thenRejected', () => {
    const item = {
      id: ACCOUNT,
      accountId: ACCOUNT,
      categoryId: null,
      installmentPlanId: null,
      invoiceId: null,
      installmentNumber: null,
      amountCents: 100,
      type: 'expense',
      description: '',
      date: '2026-01-02',
      isTransfer: false,
      reconciled: false,
      status: 'posted',
    };
    expect(transactionEnvelope.parse({ version: 'v1', data: item })).toEqual({
      version: 'v1',
      data: item,
    });
    expect(
      transactionEnvelope.safeParse({ version: 'v1', data: { ...item, user_id: 'x' } }).success,
    ).toBe(false);
    expect(
      transactionWriteConflictEnvelope.parse({ version: 'v1', error: 'account-negative-balance' }),
    ).toEqual({ version: 'v1', error: 'account-negative-balance' });
    expect(
      transactionWriteConflictEnvelope.safeParse({ version: 'v1', error: 'transaction-conflict' })
        .success,
    ).toBe(true);
    expect(
      transactionWriteConflictEnvelope.safeParse({ version: 'v1', error: 'other' }).success,
    ).toBe(false);
    expect(
      transactionWriteConflictEnvelope.safeParse({
        version: 'v1',
        error: 'transaction-conflict',
        detail: 'x',
      }).success,
    ).toBe(false);
  });
});
