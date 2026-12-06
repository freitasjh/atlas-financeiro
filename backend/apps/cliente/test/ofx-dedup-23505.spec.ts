import { beforeEach, describe, expect, it, vi } from 'vitest';
import { recalcAccountBalances } from '../src/transactions/transactions.service';
import { OfxService, isUniqueViolation } from '../src/ofx/ofx.service';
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

/** RF-04/COR-03 — SQLSTATE 23505 na cadeia `cause`, não texto e não `isWriteConflict`. */
describe('RF-04 — detecção recursiva de 23505', () => {
  it('whenCodeIsAtAnyCauseDepth_thenUniqueViolation', () => {
    expect(isUniqueViolation({ code: '23505' })).toBe(true);
    expect(isUniqueViolation({ cause: { code: '23505' } })).toBe(true);
    expect(isUniqueViolation({ cause: { cause: { code: '23505' } } })).toBe(true);
  });

  it('whenCauseHasCycle_thenTerminatesWithoutFalsePositive', () => {
    const error: { cause?: unknown } = {};
    error.cause = error;
    expect(isUniqueViolation(error)).toBe(false);
  });

  it('whenOtherSqlStatesOrNoCode_thenNotUniqueViolation', () => {
    for (const error of [{ code: '40P01' }, { code: '40001' }, { cause: { code: '40P01' } }, {}, null, '23505']) {
      expect(isUniqueViolation(error)).toBe(false);
    }
  });

  describe('pré-select por dono e conta', () => {
    beforeEach(() => vi.mocked(recalcAccountBalances).mockClear());

    it('whenHashAlreadyExists_thenDuplicatesAndNoInsertOrRecalc', async () => {
      const rows = fakeRows(2, () => 'b'.repeat(64));
      const { db } = createOfxFakeDb({
        selectRows: (sql) =>
          sql.includes('FROM cliente.transactions') ? [{ dedup_hash: 'b'.repeat(64) }] : [{ id: fakeAccountId }],
      });
      const service = new OfxService(db);
      const report = await service.importRows(
        fakeOwnerId,
        { accountId: fakeAccountId, rows },
        '2020-01-01',
      );
      expect(report).toEqual({ inserted: 0, duplicates: 2, failed: 0, aborted: 0, errors: [] });
      expect(vi.mocked(recalcAccountBalances)).not.toHaveBeenCalled();
    });

    it('whenUniqueViolationArrivesWrappedInCause_thenChunkIsResolvedRowByRow', async () => {
      const rows = fakeRows(2);
      const { db } = createOfxFakeDb({
        selectRows: (sql) => (sql.includes('FROM cliente.accounts') ? [{ id: fakeAccountId }] : []),
        failOn: ({ txIndex, sql }) =>
          txIndex === 2 && sql.includes('INSERT INTO cliente.transactions')
            ? { cause: { cause: { code: '23505' } } }
            : undefined,
      });
      const service = new OfxService(db);
      const report = await service.importRows(
        fakeOwnerId,
        { accountId: fakeAccountId, rows },
        '2020-01-01',
      );
      expect(report.inserted).toBe(2);
      expect(report.duplicates).toBe(0);
      expect(report.failed).toBe(0);
    });
  });
});
