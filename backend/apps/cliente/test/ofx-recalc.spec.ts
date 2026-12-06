import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ConflictException } from '@nestjs/common';
import {
  lockAccountsForBalance,
  recalcAccountBalances,
} from '../src/transactions/transactions.service';
import { OfxService } from '../src/ofx/ofx.service';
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
const AS_OF = '2020-01-02';

/** RF-06 — uma chamada à fórmula única, só se algo foi gravado. */
describe('RF-06 — recalc único e condicionado', () => {
  beforeEach(() => {
    vi.mocked(lockAccountsForBalance).mockClear();
    vi.mocked(recalcAccountBalances).mockClear();
    vi.mocked(recalcAccountBalances).mockImplementation(async () => undefined);
  });

  it('whenRowsAreInserted_thenLockAndRecalcAreCalledOnceWithCivilAsOf', async () => {
    const { db, state } = createOfxFakeDb({ selectRows: accountRows });
    await new OfxService(db).importRows(
      fakeOwnerId,
      { accountId: fakeAccountId, rows: fakeRows(1) },
      AS_OF,
    );
    expect(vi.mocked(lockAccountsForBalance)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(lockAccountsForBalance).mock.calls[0]?.[2]).toEqual([fakeAccountId]);
    expect(vi.mocked(recalcAccountBalances)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(recalcAccountBalances).mock.calls[0]?.[2]).toEqual([fakeAccountId]);
    expect(vi.mocked(recalcAccountBalances).mock.calls[0]?.[3]).toBe(AS_OF);
    expect(state.executed.some((sql) => sql.includes('set_config'))).toBe(true);
  });

  it('whenNothingIsInserted_thenNoLockAndNoRecalc', async () => {
    const hash = 'c'.repeat(64);
    const { db } = createOfxFakeDb({
      selectRows: (sql) => {
        if (sql.includes('FROM cliente.transactions')) return [{ dedup_hash: hash }];
        return accountRows(sql);
      },
    });
    const report = await new OfxService(db).importRows(
      fakeOwnerId,
      { accountId: fakeAccountId, rows: fakeRows(2, () => hash) },
      AS_OF,
    );
    expect(report.inserted).toBe(0);
    expect(vi.mocked(lockAccountsForBalance)).not.toHaveBeenCalled();
    expect(vi.mocked(recalcAccountBalances)).not.toHaveBeenCalled();
  });

  it('whenRecalcFails_thenErrorIsNotSwallowed', async () => {
    vi.mocked(recalcAccountBalances).mockImplementationOnce(async () => {
      throw new ConflictException({ version: 'v1', error: 'account-negative-balance' });
    });
    const { db } = createOfxFakeDb({ selectRows: accountRows });
    await expect(
      new OfxService(db).importRows(
        fakeOwnerId,
        { accountId: fakeAccountId, rows: fakeRows(1) },
        AS_OF,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
