import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

/** Suíte unitária do módulo `ofx`: DB falso no limite (Drizzle `tx.execute`). */
export interface OfxExecuteContext {
  readonly txIndex: number;
  readonly executeIndex: number;
  readonly sql: string;
}

export interface OfxFakeOptions {
  /** Lança o valor devolvido (erro injetado) na chamada escolhida. */
  readonly failOn?: (context: OfxExecuteContext) => unknown | undefined;
  /** Linhas devolvidas por um `SELECT` — validação de dono e hashes. */
  readonly selectRows?: (sql: string) => unknown[];
}

function flatten(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(flatten).join('');
  if (value && typeof value === 'object') {
    const node = value as { queryChunks?: unknown[]; value?: unknown };
    if (node.queryChunks) return node.queryChunks.map(flatten).join('');
    if ('value' in node) return flatten(node.value);
  }
  return '';
}

export function createOfxFakeDb(options: OfxFakeOptions = {}): {
  db: NodePgDatabase;
  state: { txIndex: number; executeIndex: number; executed: string[] };
} {
  const state = { txIndex: 0, executeIndex: 0, executed: [] as string[] };
  const db = {
    transaction: async <T>(
      work: (tx: { execute: (query: unknown) => Promise<{ rows: unknown[] }> }) => Promise<T>,
    ): Promise<T> => {
      state.txIndex += 1;
      const txIndex = state.txIndex;
      return work({
        execute: async (query: unknown) => {
          state.executeIndex += 1;
          const sql = flatten(query);
          state.executed.push(sql);
          const injected = options.failOn?.({ txIndex, executeIndex: state.executeIndex, sql });
          if (injected !== undefined && injected !== null) throw injected;
          const rows = /^\s*SELECT\b/i.test(sql) ? (options.selectRows?.(sql) ?? []) : [];
          return { rows };
        },
      });
    },
  };
  return { db: db as unknown as NodePgDatabase, state };
}

export const fakeAccountId = '11111111-1111-4111-8111-111111111111';
export const fakeOwnerId = '22222222-2222-4222-8222-222222222222';
export const fakeCategoryId = '33333333-3333-4333-8333-333333333333';

export function fakeRows(count: number, hash = (index: number) => `${index}`.padStart(64, 'a')) {
  return Array.from({ length: count }, (_, index) => ({
    date: '2020-01-02',
    description: `linha-${index}`,
    amount_cents: 100,
    type: 'expense' as const,
    category_id: null,
    fitid: `FITID-${index}`,
    dedup_hash: hash(index),
  }));
}
