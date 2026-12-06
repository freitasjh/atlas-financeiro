import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

/** Suíte unitária de budgets: DB falso SOMENTE no limite (Drizzle builder/tx). */
export interface BudgetFakeOptions {
  /** Linhas devolvidas por cada `select`, na ordem em que o serviço os emite. */
  readonly selectRows?: readonly (readonly unknown[])[];
  readonly insertRows?: readonly unknown[];
  readonly updateRows?: readonly unknown[];
  readonly insertError?: unknown;
  readonly updateError?: unknown;
}

function flatten(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(flatten).join('');
  if (value && typeof value === 'object') {
    const node = value as { queryChunks?: unknown[]; value?: unknown; name?: unknown };
    if (node.queryChunks) return node.queryChunks.map(flatten).join('');
    if (typeof node.name === 'string') return node.name;
    if ('value' in node) return flatten(node.value);
  }
  return '';
}

function chainFor<T>(rows: readonly T[], onWhere: (condition: unknown) => void): PromiseLike<T[]> {
  const chain: Record<string, unknown> = {
    from: () => chain,
    where: (condition: unknown) => {
      onWhere(condition);
      return chain;
    },
    orderBy: () => chain,
    limit: () => chain,
    for: () => chain,
    groupBy: () => chain,
    then: (resolve: (rows: T[]) => unknown, reject?: (error: unknown) => unknown) =>
      Promise.resolve([...rows]).then(resolve, reject),
  };
  return chain as unknown as PromiseLike<T[]>;
}

export function createBudgetFakeDb(options: BudgetFakeOptions = {}): {
  db: NodePgDatabase;
  state: { txCount: number; selects: number; whereClauses: string[]; executions: string[] };
} {
  const state = {
    txCount: 0,
    selects: 0,
    whereClauses: [] as string[],
    executions: [] as string[],
  };

  const tx = {
    execute: async (query: unknown): Promise<{ rows: unknown[] }> => {
      state.executions.push(flatten(query));
      return { rows: [] };
    },
    select: () => {
      const rows = options.selectRows?.[state.selects] ?? [];
      state.selects += 1;
      return chainFor(rows, (condition) => state.whereClauses.push(flatten(condition)));
    },
    insert: () => ({
      values: () => ({
        returning: () =>
          chainFor(options.insertRows ?? [], () => undefined).then(() => {
            if (options.insertError !== undefined) throw options.insertError;
            return options.insertRows ?? [];
          }),
      }),
    }),
    update: () => ({
      set: () => ({
        where: () => ({
          returning: () =>
            chainFor(options.updateRows ?? [], () => undefined).then(() => {
              if (options.updateError !== undefined) throw options.updateError;
              return options.updateRows ?? [];
            }),
        }),
      }),
    }),
    delete: () => ({
      where: () => ({
        returning: () => chainFor(options.updateRows ?? [], () => undefined),
      }),
    }),
  };

  const db = {
    transaction: async <T>(work: (transaction: typeof tx) => Promise<T>): Promise<T> => {
      state.txCount += 1;
      return work(tx);
    },
  };

  return { db: db as unknown as NodePgDatabase, state };
}
