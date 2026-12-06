import { beforeEach, describe, expect, it, vi } from 'vitest';
import { lockAccountsForBalance, recalcAccountBalances } from '../src/transactions/transactions.service';
import { OfxService, chunkOf } from '../src/ofx/ofx.service';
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

const accountRows = (sql: string) => (sql.includes('FROM cliente.accounts') ? [{ id: fakeAccountId }] : []);
const isInsert = (sql: string) => sql.includes('INSERT INTO cliente.transactions');

/** RF-05/D-02 — chunks de 500 e relatório parcial com quatro contadores. */
describe('RF-05 — chunks e relatório parcial', () => {
  beforeEach(() => {
    vi.mocked(recalcAccountBalances).mockClear();
    vi.mocked(lockAccountsForBalance).mockClear();
  });

  it('when1000Rows_thenTwoChunksOf500AndFullReport', async () => {
    const rows = fakeRows(1000);
    expect(chunkOf(rows, 500).map((chunk) => chunk.length)).toEqual([500, 500]);
    const { db, state } = createOfxFakeDb({ selectRows: accountRows });
    const report = await new OfxService(db).importRows(
      fakeOwnerId,
      { accountId: fakeAccountId, rows },
      '2020-01-01',
    );
    expect(report).toEqual({ inserted: 1000, duplicates: 0, failed: 0, aborted: 0, errors: [] });
    expect(state.executed.filter((sql) => isInsert(sql))).toHaveLength(2);
    expect(vi.mocked(recalcAccountBalances)).toHaveBeenCalledTimes(1);
  });

  it('whenChunk23505IsMixed_thenRowsAreRetriedIndividuallyAndCountersArePreserved', async () => {
    const rows = fakeRows(503);
    const { db, state } = createOfxFakeDb({
      selectRows: accountRows,
      failOn: ({ txIndex, sql }) => {
        if (!isInsert(sql)) return undefined;
        if (txIndex === 3) return { cause: { code: '23505' } };
        if (txIndex === 5) return { code: '23505' };
        if (txIndex === 6) return { code: 'P0001' };
        return undefined;
      },
    });
    const report = await new OfxService(db).importRows(
      fakeOwnerId,
      { accountId: fakeAccountId, rows },
      '2020-01-01',
    );
    expect(report).toEqual({
      inserted: 501,
      duplicates: 1,
      failed: 1,
      aborted: 0,
      errors: ['row-insert'],
    });
    expect(state.txIndex).toBe(7);
  });

  it('whenChunk2FailsForReal_thenItsPayloadIsFailedAndNextChunksAreAborted', async () => {
    const rows = fakeRows(1001);
    const { db, state } = createOfxFakeDb({
      selectRows: accountRows,
      failOn: ({ txIndex, sql }) =>
        txIndex === 3 && isInsert(sql) ? { code: 'P0001' } : undefined,
    });
    const report = await new OfxService(db).importRows(
      fakeOwnerId,
      { accountId: fakeAccountId, rows },
      '2020-01-01',
    );
    expect(report).toEqual({
      inserted: 500,
      duplicates: 0,
      failed: 500,
      aborted: 1,
      errors: ['chunk-2'],
    });
    expect(state.txIndex).toBe(4);
  });

  it('whenRowIsInvalid_thenItIsCountedAsFailedAndNeverInserted', async () => {
    const [valid, invalid] = fakeRows(2);
    const rows = [valid, { ...invalid, amount_cents: 1.5 }] as never as typeof valid[];
    const { db, state } = createOfxFakeDb({ selectRows: accountRows });
    const report = await new OfxService(db).importRows(
      fakeOwnerId,
      { accountId: fakeAccountId, rows },
      '2020-01-01',
    );
    expect(report).toEqual({ inserted: 1, duplicates: 0, failed: 1, aborted: 0, errors: [] });
    expect(state.executed.filter((sql) => isInsert(sql))).toHaveLength(1);
  });
});
