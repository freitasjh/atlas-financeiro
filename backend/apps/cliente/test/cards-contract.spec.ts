import { describe, expect, it } from 'vitest';
import {
  cardPurchaseRequest,
  cardsErrorEnvelope,
  createCreditCardRequest,
  createInvoiceRequest,
  installmentsRequest,
  invoiceEnvelope,
  invoiceListEnvelope,
  payInvoiceRequest,
  updateCreditCardRequest,
} from '@shared/v1';

/**
 * RF-08 — acréscimo aditivo ao v1. Todo request de escrita é `strictObject`:
 * dono, tenant, valor de fatura e carimbo de quitação são rejeitados e nomeados.
 */
const WRITE_SCHEMAS = [
  ['createCreditCardRequest', createCreditCardRequest],
  ['updateCreditCardRequest', updateCreditCardRequest],
  ['createInvoiceRequest', createInvoiceRequest],
  ['payInvoiceRequest', payInvoiceRequest],
  ['cardPurchaseRequest', cardPurchaseRequest],
  ['installmentsRequest', installmentsRequest],
] as const;

const FORBIDDEN = [
  'user_id',
  'userId',
  'sub',
  'tenant_id',
  'tenantId',
  'total_cents',
  'paid_cents',
  'paidCents',
  'paid_at',
  'status',
  'is_transfer',
  'invoice_id',
  'installment_plan_id',
];

describe('RF-08 — contrato v1 aditivo e strictObject', () => {
  it('whenOwnerOrMoneyFieldsAreSent_thenEveryWriteSchemaRejectsAndNamesTheField', () => {
    const samples: Record<string, Record<string, unknown>> = {
      createCreditCardRequest: {
        accountId: '00000000-0000-4000-8000-000000000001',
        name: 'Cartao',
        limitCents: 10000,
        closingDay: 10,
        dueDay: 17,
      },
      updateCreditCardRequest: { name: 'Cartao' },
      createInvoiceRequest: {
        creditCardId: '00000000-0000-4000-8000-000000000002',
        periodStart: '2026-12-01',
        periodEnd: '2026-12-10',
        dueDate: '2026-12-17',
      },
      payInvoiceRequest: {
        accountId: '00000000-0000-4000-8000-000000000003',
        date: '2026-12-05',
      },
      cardPurchaseRequest: {
        cardId: '00000000-0000-4000-8000-000000000002',
        description: 'Compra',
        totalCents: 100,
        date: '2026-12-05',
      },
      installmentsRequest: {
        cardId: '00000000-0000-4000-8000-000000000002',
        description: 'Compra',
        totalCents: 100,
        count: 2,
        firstDate: '2026-12-05',
      },
    };

    for (const [name, schema] of WRITE_SCHEMAS) {
      for (const field of FORBIDDEN) {
        const result = schema.safeParse({ ...samples[name], [field]: 1 });
        expect(result.success, `${name} aceitou ${field}`).toBe(false);
        if (!result.success) {
          expect(JSON.stringify(result.error.issues), `${name} não nomeou ${field}`).toContain(field);
        }
      }
    }
  });

  it('whenValidEnvelopesAreParsed_thenVersionIsLiteralV1', () => {
    const item = {
      id: '00000000-0000-4000-8000-000000000004',
      creditCardId: '00000000-0000-4000-8000-000000000002',
      periodStart: '2026-12-01',
      periodEnd: '2026-12-10',
      dueDate: '2026-12-17',
      status: 'open',
      totalCents: 0,
      paidCents: 0,
      paidAt: null,
    };
    expect(invoiceEnvelope.parse({ version: 'v1', data: item }).version).toBe('v1');
    expect(invoiceListEnvelope.parse({ version: 'v1', data: [item] }).data).toHaveLength(1);
    expect(invoiceEnvelope.safeParse({ version: 'v2', data: item }).success).toBe(false);
  });

  it('whenNamedErrorsAreParsed_thenOnlyFrozenRf03LabelsAreAccepted', () => {
    for (const error of [
      'card-not-found',
      'card-has-history',
      'invoice-already-paid',
      'invoice-nothing-to-pay',
      'invoice-tenant-mismatch',
      'invoice-paid-locked',
      'invoice-not-found',
      'account-not-found',
      'plan-has-history',
    ]) {
      expect(cardsErrorEnvelope.parse({ version: 'v1', error }).error).toBe(error);
    }
    expect(
      cardsErrorEnvelope.safeParse({ version: 'v1', error: 'someone-elses-invoice-id' }).success,
    ).toBe(false);
  });

  it('whenCentsAreFractional_thenPurchaseAndInstallmentsReject', () => {
    const base = { description: 'Compra', date: '2026-12-05', totalCents: 10.5 };
    expect(cardPurchaseRequest.safeParse(base).success).toBe(false);
    expect(installmentsRequest.safeParse({ ...base, count: 2 }).success).toBe(false);
    expect(installmentsRequest.safeParse({ ...base, totalCents: 10, count: 1 }).success).toBe(false);
  });
});
