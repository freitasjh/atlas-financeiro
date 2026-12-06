import { describe, expect, it } from 'vitest';
import {
  ofxImportEnvelope,
  ofxImportReport,
  ofxImportRequest,
  ofxImportRow,
  fieldErrorEnvelopeSchema,
  listTransactionsQuery,
  transactionItem,
} from '@shared/v1';

/** RF-02/RF-07 — contrato v1 ADITIVO: sete campos por linha, dono nunca no payload. */
const ROW = {
  date: '2020-01-02',
  description: 'padaria',
  amount_cents: 1234,
  type: 'expense' as const,
  category_id: null,
  fitid: 'FITID-1',
  dedup_hash: 'a'.repeat(64),
};
const BODY = { accountId: '11111111-1111-4111-8111-111111111111', rows: [ROW] };

describe('RF-07 — contrato v1 de importação OFX', () => {
  it('whenValidBody_thenStrictRowAndEnvelopeParse', () => {
    expect(ofxImportRow.safeParse(ROW).success).toBe(true);
    expect(ofxImportRequest.safeParse(BODY).success).toBe(true);
    expect(
      ofxImportEnvelope.safeParse({
        version: 'v1',
        data: { inserted: 1, duplicates: 0, failed: 0, aborted: 0, errors: [] },
      }).success,
    ).toBe(true);
  });

  it('whenOwnerFieldsAreSent_thenStrictObjectRejectsNamingTheField', () => {
    for (const field of ['user_id', 'userId', 'sub', 'tenant_id', 'reconciled', 'is_transfer']) {
      const parsed = ofxImportRequest.safeParse({ ...BODY, [field]: 'x' });
      expect(parsed.success, field).toBe(false);
      if (!parsed.success) {
        expect(JSON.stringify(parsed.error.issues)).toContain(field);
      }
    }
    expect(fieldErrorEnvelopeSchema.safeParse({ version: 'v1', field: 'user_id', message: 'x' }).success).toBe(true);
  });

  it('whenRowHasExtraField_thenRejected', () => {
    for (const field of ['accountId', 'account_id', 'id', 'selected', 'dup']) {
      expect(ofxImportRow.safeParse({ ...ROW, [field]: 'x' }).success, field).toBe(false);
    }
  });

  it('whenDedupHashIsNot64LowerHex_thenInvalidDedup', () => {
    for (const hash of ['A'.repeat(64), 'a'.repeat(63), 'g'.repeat(64), '']) {
      const parsed = ofxImportRow.safeParse({ ...ROW, dedup_hash: hash });
      expect(parsed.success, hash).toBe(false);
      if (!parsed.success) expect(JSON.stringify(parsed.error.issues)).toContain('invalid-dedup');
    }
  });

  it('whenDateIsCivilIso_thenAcceptedAndMmDdOrImpossibleDateRejectedAsInvalidDate', () => {
    expect(ofxImportRow.safeParse(ROW).success).toBe(true);
    for (const date of ['01/02/2020', '2020-02-30', '2020-13-01']) {
      const parsed = ofxImportRow.safeParse({ ...ROW, date });
      expect(parsed.success, date).toBe(false);
      if (!parsed.success) expect(JSON.stringify(parsed.error.issues)).toContain('invalid-date');
    }
  });

  it('whenOptionalFieldsAreNullAndCentsIsZero_thenAccepted', () => {
    expect(ofxImportRow.safeParse({ ...ROW, category_id: null, fitid: null, amount_cents: 0 }).success).toBe(true);
    expect(ofxImportRow.safeParse({ ...ROW, amount_cents: 1.5 }).success).toBe(false);
  });

  it('whenReportHasAllCounters_thenAdheresToFrozenShape', () => {
    const report = { inserted: 2, duplicates: 1, failed: 3, aborted: 4, errors: ['chunk-2', 'row-insert'] };
    expect(ofxImportReport.parse(report)).toEqual(report);
    expect(ofxImportEnvelope.safeParse({ version: 'v2', data: report }).success).toBe(false);
  });

  it('whenLegacyRowIsMapped_thenExactlySevenContractKeysAreSent', () => {
    const legacy = {
      id: 'legacy-id',
      selected: true,
      dup: false,
      date: ROW.date,
      description: ROW.description,
      amount_cents: ROW.amount_cents,
      type: ROW.type,
      category_id: ROW.category_id,
      fitid: ROW.fitid,
      dedup_hash: ROW.dedup_hash,
    };
    const mapped = {
      date: legacy.date,
      description: legacy.description,
      amount_cents: legacy.amount_cents,
      type: legacy.type,
      category_id: legacy.category_id,
      fitid: legacy.fitid,
      dedup_hash: legacy.dedup_hash,
    };
    expect(Object.keys(mapped).sort()).toEqual(Object.keys(ROW).sort());
    expect(ofxImportRow.parse(mapped)).toEqual(ROW);
  });

  it('whenExistingSchemasAreRead_thenTheyStillParseTheirOriginalShapes', () => {
    expect(listTransactionsQuery.safeParse({}).success).toBe(true);
    expect(transactionItem.safeParse({}).success).toBe(false);
  });
});
