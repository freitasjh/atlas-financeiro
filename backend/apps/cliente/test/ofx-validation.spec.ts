import { describe, expect, it, vi } from 'vitest';
import { ofxImportRow } from '@shared/v1';
import { OfxService, assertImportLimit } from '../src/ofx/ofx.service';
import {
  createOfxFakeDb,
  fakeAccountId,
  fakeOwnerId,
  fakeRows,
} from './support/ofx-fake-db';

vi.mock('../src/transactions/transactions.service', () => ({
  lockAccountsForBalance: vi.fn(async () => new Map()),
  recalcAccountBalances: vi.fn(async () => undefined),
  utcToday: () => '2020-01-01',
}));

/** RF-03/G1/G4 — limites, datas e dono validados na borda, sem PII. */
describe('RF-03 — validação na borda', () => {
  it('whenRowsAreAtLimit_thenAcceptedAndOneMoreIsRejected', () => {
    const body = { accountId: fakeAccountId, rows: fakeRows(5000) };
    expect(() => assertImportLimit(body)).not.toThrow();
    expect(() => assertImportLimit({ ...body, rows: fakeRows(5001) })).toThrow(/import-limit-exceeded/);
  });

  it('whenPayloadIsAround2Mb_thenOnlyAboveLimitIsRejected', () => {
    let size = 2 * 1024 * 1024;
    let body = { accountId: fakeAccountId, rows: [{ description: 'x'.repeat(size) }] };
    while (Buffer.byteLength(JSON.stringify(body)) > 2 * 1024 * 1024) {
      size -= 1;
      body = { accountId: fakeAccountId, rows: [{ description: 'x'.repeat(size) }] };
    }
    expect(() => assertImportLimit(body)).not.toThrow();
    expect(() =>
      assertImportLimit({ ...body, rows: [{ description: 'x'.repeat(size + 1) }] }),
    ).toThrow(/import-limit-exceeded/);
  });

  it('whenDateIsMmDd_thenContractRejectsWithNamedErrorWithoutConversion', () => {
    const row = fakeRows(1)[0];
    const parsed = ofxImportRow.safeParse({ ...row, date: '01/02/2020' });
    expect(parsed.success).toBe(false);
    if (!parsed.success) expect(JSON.stringify(parsed.error.issues)).toContain('invalid-date');
  });

  it('whenSubIsNotUuid_thenFixed404BeforeAnyQuery', async () => {
    const { db } = createOfxFakeDb();
    await expect(
      new OfxService(db).importRows('not-a-uuid', {
        accountId: fakeAccountId,
        rows: fakeRows(1),
      }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('whenAccountBelongsToAnotherOwner_then404AndNoInsert', async () => {
    const { db, state } = createOfxFakeDb({ selectRows: () => [] });
    await expect(
      new OfxService(db).importRows(
        fakeOwnerId,
        { accountId: fakeAccountId, rows: fakeRows(1) },
        '2020-01-01',
      ),
    ).rejects.toMatchObject({ status: 404, message: 'account-not-found' });
    expect(state.executed.some((sql) => sql.includes('INSERT INTO cliente.transactions'))).toBe(false);
  });

  it('whenCategoryBelongsToAnotherOwner_then404AndNoInsert', async () => {
    const { db, state } = createOfxFakeDb({
      selectRows: (sql) => (sql.includes('FROM cliente.accounts') ? [{ id: fakeAccountId }] : []),
    });
    const rows = [{ ...fakeRows(1)[0], category_id: '44444444-4444-4444-8444-444444444444' }];
    await expect(
      new OfxService(db).importRows(
        fakeOwnerId,
        { accountId: fakeAccountId, rows },
        '2020-01-01',
      ),
    ).rejects.toMatchObject({ status: 404, message: 'category-not-found' });
    expect(state.executed.some((sql) => sql.includes('INSERT INTO cliente.transactions'))).toBe(false);
  });
});
