import { describe, expect, it } from 'vitest';
import { transferEnvelope, transferRequest } from '../index';

/**
 * RF-04 — contrato `v1` ADITIVO de transferência: `strictObject` rejeita
 * dono/grupo/destino/isTransfer/categoria/tipo/reconciled e qualquer chave
 * desconhecida; `amountCents` inteiro > 0; `date` YYYY-MM-DD; resposta
 * `{outId, inId, splitGroupId}`.
 */
const SOURCE = '11111111-1111-4111-8111-111111111111';
const TARGET = '22222222-2222-4222-8222-222222222222';

const VALID = {
  sourceAccountId: SOURCE,
  targetAccountId: TARGET,
  amountCents: 100,
  description: 'aluguel',
  date: '2026-01-02',
};

function rejectedField(value: unknown): string {
  const result = transferRequest.safeParse(value);
  expect(result.success).toBe(false);
  if (result.success) throw new Error('transfer: payload inválido deveria falhar');
  const issue = result.error.issues[0] as { path?: PropertyKey[]; message?: string } | undefined;
  const path = issue?.path?.[0];
  if (path !== undefined) return String(path);
  const key = /Unrecognized keys?: "([^"]+)"/.exec(String(issue?.message ?? ''));
  return key?.[1] ?? '';
}

describe('RF-04 — contrato v1 de transferência', () => {
  it('whenTransferIsValid_thenParsedWithTrimmedDescription', () => {
    expect(transferRequest.parse(VALID)).toEqual(VALID);
    expect(transferRequest.safeParse({ ...VALID, description: undefined }).success).toBe(true);
  });

  it('whenForbiddenOrUnknownFieldComesIn_thenRejectedNamingIt', () => {
    for (const key of [
      'user_id',
      'userId',
      'tenant_id',
      'tenantId',
      'isTransfer',
      'transferDestinationAccountId',
      'splitGroupId',
      'invoiceId',
      'installmentPlanId',
      'categoryId',
      'type',
      'reconciled',
      'id',
      'accountId',
      'currentBalanceCents',
    ]) {
      expect(rejectedField({ ...VALID, [key]: 'x' }), key).toBe(key);
    }
  });

  it('whenAmountIsNotPositiveInteger_thenRejectedNamingAmountCents', () => {
    for (const amountCents of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
      expect(rejectedField({ ...VALID, amountCents })).toBe('amountCents');
    }
  });

  it('whenDateIsNotIsoDate_thenRejectedNamingDate', () => {
    expect(rejectedField({ ...VALID, date: '02/01/2026' })).toBe('date');
    expect(rejectedField({ ...VALID, date: '2026-13-40' })).toBe('date');
  });

  it('whenAccountIdIsNotUuid_thenRejectedNamingTheField', () => {
    expect(rejectedField({ ...VALID, sourceAccountId: 'x' })).toBe('sourceAccountId');
    expect(rejectedField({ ...VALID, targetAccountId: 'x' })).toBe('targetAccountId');
  });

  it('whenEnvelopeIsValid_thenOutInAndGroupAreUuids', () => {
    const outId = '33333333-3333-4333-8333-333333333333';
    const inId = '44444444-4444-4434-8444-444444444444';
    const splitGroupId = '55555555-5555-4555-8555-555555555555';
    expect(transferEnvelope.parse({ version: 'v1', data: { outId, inId, splitGroupId } })).toEqual({
      version: 'v1',
      data: { outId, inId, splitGroupId },
    });
    expect(
      transferEnvelope.safeParse({ version: 'v1', data: { outId, inId } }).success,
    ).toBe(false);
  });
});
