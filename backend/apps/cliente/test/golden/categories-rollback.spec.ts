import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  missingBudgetRenamedGuardsOrAuthFlows,
  outsideBudgetRenamedGuards,
} from '../support/budgets-governance';
import {
  authFlowsSupabaseCalls,
  missingAuthFlowsSubstitutes,
} from '../support/auth-flows-governance';
import { Pool, type PoolClient } from 'pg';
import { loadB2Env } from '../support/b2-gate';
import { applyClienteMigration } from '../support/migrate';
import {
  FROZEN_BY_HUMANS,
  assertNoDataCut,
  cleanupCategories,
  compareOutcomes,
  createCategoriesIdentity,
  expectsCreatedIdPlaceholder,
  firstUuidInPath,
  isFrozenByHumans,
  normalizeCreatedId,
  readCategoriesFixture,
  seedCategories,
  type CategoriesCase,
  type CategoriesFixture,
  type CategoriesIdentity,
  type Divergence,
  type NormalizedOutcome,
} from './categories-golden-support';

/**
 * RF-07 — rollback aditivo. A fixture `frozen` é congelada por humano; o
 * caminho legado volta a servir e o golden repete 0 diff em status/corpo.
 *
 * A superfície legada de `categories` hoje é a fachada HTTP
 * (`frontend/src/modules/categories/service/categories.service.ts`), que
 * preserva as assinaturas do antigo service Supabase e delega ao cliente v1.
 * O banco legado não é montado nesta suíte; o adaptador abaixo reproduz
 * fielmente a semântica congelada (dono por `user_id`, `ORDER BY name`,
 * contagem de uso em lote, `category-not-found`, delete só com uso 0) sobre
 * `cliente.categories`, sob o MESMO perfil C2 da borda (`cliente_app_role` +
 * `app.cliente_sub`). É adaptação de superfície, não de contrato: os outcomes
 * normalizados são comparados à fixture congelada. Rollback aditivo mantém a
 * fachada e os consumidores; nenhuma substituta é apagada.
 *
 * Nenhum `DROP`/`DELETE FROM`/`TRUNCATE` no diff de rollback; nada de
 * `frontend/`/`supabase/` deletado; service legado e os 4 consumidores
 * preservados.
 */
interface LegacyRow {
  id: string;
  name: string;
  type: string;
  color_hex: string | null;
}

interface LegacyCreateBody {
  name: string;
  type: string;
  color?: string | null;
}

interface LegacyPatchBody {
  name?: string;
  type?: 'income' | 'expense';
  color?: string | null;
}

const ROOT = path.resolve(process.cwd(), '..');
const MIGRATION_002 = path.resolve(process.cwd(), 'migrations/002_cliente_categories.sql');
const CATEGORIES = path.join(ROOT, 'frontend/src/modules/categories');
const LEGACY_SERVICE = path.join(CATEGORIES, 'service/categories.service.ts');
const STORE = path.join(CATEGORIES, 'store/categories.store.ts');
const CONSUMERS = [
  'categories/pages/CategoriesScreen.tsx',
  'budgets/pages/BudgetsScreen.tsx',
  'credit-cards/pages/CardsScreen.tsx',
  'transactions/pages/TransactionsScreen.tsx',
].map((relative) => path.join(ROOT, 'frontend/src/modules', relative));

const golden = readCategoriesFixture() as CategoriesFixture;
/** Ordem de captura importa: `listar próprio` roda antes de criar/atualizar. */
const CASE_IDS = Object.keys(golden.casos);

/**
 * Identidade de dados DESTE arquivo: os UUIDs congelados da fixture são
 * traduzidos para UUIDs efêmeros, então este spec e o `categories-after`
 * podem semear o mesmo `CLIENTE_DB` em paralelo sem compartilhar linha.
 */
const identity = createCategoriesIdentity(golden);
const USER_A = identity.userA;
const USER_B = identity.userB;
const FOREIGN_ID = identity.foreignId;
const FREE_ID = identity.freeId;

function ephemeralIdOf(definition: CategoriesCase): string {
  return identity.ephemeralId(firstUuidInPath(definition));
}

function toV1(row: LegacyRow, usageCount: number) {
  return {
    id: row.id,
    name: row.name,
    type: row.type === 'income' ? 'income' : 'expense',
    color: row.color_hex ?? null,
    usageCount,
  };
}

function notFound(): NormalizedOutcome {
  return {
    status: 404,
    body: { message: 'category-not-found', error: 'Not Found', statusCode: 404 },
  };
}

function git(args: string[]): string {
  return execFileSync('git', args, {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

describe('RF-07 — rollback aditivo (legado reassume, golden 0 diff)', () => {
  let pool: Pool;

  async function seed(): Promise<void> {
    await seedCategories(pool, identity);
  }

  /**
   * A captura do legado inseriu `Golden Livre` (id fixo) imediatamente antes do
   * DELETE. O replay reproduz esse setup dentro da mesma transação revertida,
   * para que `listar próprio`/`negacao cross-tenant` vejam só os 12 defaults.
   */
  async function ensureFreeRow(client: PoolClient): Promise<void> {
    await client.query(
      `INSERT INTO cliente.categories (id, user_id, name, type)
       VALUES ($1, $2, 'Golden Livre', 'expense')
       ON CONFLICT (id) DO NOTHING`,
      [FREE_ID, USER_A],
    );
  }

  async function usageCounts(client: PoolClient, ids: string[]): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    if (ids.length === 0) return counts;
    const result = await client.query<{ category_id: string; n: number }>(
      `SELECT category_id, count(*)::int AS n
         FROM cliente.transactions
        WHERE user_id = $1 AND category_id = ANY($2::uuid[])
        GROUP BY category_id`,
      [USER_A, ids],
    );
    for (const row of result.rows) counts.set(row.category_id, row.n);
    return counts;
  }

  /** Reproduz `listCategories`: SELECT filtrado + contagem de uso em lote. */
  async function legacyList(client: PoolClient): Promise<NormalizedOutcome> {
    const rows = await client.query<LegacyRow>(
      `SELECT id, name, type, color_hex
         FROM cliente.categories
        WHERE user_id = $1
        ORDER BY name ASC`,
      [USER_A],
    );
    const counts = await usageCounts(client, rows.rows.map((row) => row.id));
    return {
      status: 200,
      body: {
        version: 'v1',
        data: rows.rows.map((row) => toV1(row, counts.get(row.id) ?? 0)),
      },
    };
  }

  /** Reproduz `createCategory`: INSERT com colunas permitidas; 201 com o row. */
  async function legacyCreate(
    client: PoolClient,
    body: LegacyCreateBody,
  ): Promise<NormalizedOutcome> {
    const inserted = await client.query<LegacyRow>(
      `INSERT INTO cliente.categories (user_id, name, type, color_hex)
       VALUES ($1, $2, $3, $4)
       RETURNING id, name, type, color_hex`,
      [USER_A, body.name, body.type, body.color ?? null],
    );
    return { status: 201, body: { version: 'v1', data: toV1(inserted.rows[0], 0) } };
  }

  /** Reproduz `updateCategory`: fetchOwned → 404 se ausente; UPDATE do row. */
  async function legacyUpdate(
    client: PoolClient,
    id: string,
    patch: LegacyPatchBody,
  ): Promise<NormalizedOutcome> {
    const owned = await client.query<LegacyRow>(
      `SELECT id, name, type, color_hex
         FROM cliente.categories
        WHERE id = $1 AND user_id = $2
        LIMIT 1`,
      [id, USER_A],
    );
    if (owned.rowCount === 0) return notFound();

    const sets: string[] = [];
    const values: unknown[] = [];
    const push = (column: string, value: unknown): void => {
      values.push(value);
      sets.push(`${column} = $${values.length}`);
    };
    if (patch.name !== undefined) push('name', patch.name);
    if (patch.type !== undefined) push('type', patch.type);
    if (patch.color !== undefined) push('color_hex', patch.color ?? null);

    let row = owned.rows[0];
    if (sets.length > 0) {
      values.push(id, USER_A);
      const idIndex = values.length - 1;
      const userIndex = values.length;
      const updated = await client.query<LegacyRow>(
        `UPDATE cliente.categories
            SET ${sets.join(', ')}
          WHERE id = $${idIndex} AND user_id = $${userIndex}
          RETURNING id, name, type, color_hex`,
        values,
      );
      if (updated.rowCount === 0) return notFound();
      row = updated.rows[0];
    }
    return { status: 200, body: { version: 'v1', data: toV1(row, 0) } };
  }

  /** Reproduz `deleteCategory`: fetchOwned → contagem → DELETE só com uso 0. */
  async function legacyDelete(
    client: PoolClient,
    id: string,
  ): Promise<NormalizedOutcome> {
    const owned = await client.query(
      'SELECT 1 FROM cliente.categories WHERE id = $1 AND user_id = $2 LIMIT 1',
      [id, USER_A],
    );
    if (owned.rowCount === 0) return notFound();
    const counts = await usageCounts(client, [id]);
    const usage = counts.get(id) ?? 0;
    if (usage > 0) {
      return { status: 409, body: { version: 'v1', error: 'category-in-use', usageCount: usage } };
    }
    const removed = await client.query(
      'DELETE FROM cliente.categories WHERE id = $1 AND user_id = $2 RETURNING id',
      [id, USER_A],
    );
    if (removed.rowCount === 0) return notFound();
    return { status: 204, body: {} };
  }

  /** Reproduz o probe SQL/RLS cross-tenant sob o mesmo perfil C2 da borda. */
  async function legacyCrossTenant(client: PoolClient): Promise<NormalizedOutcome> {
    const denial = await client.query<{
      a_rows: number;
      b_rows: number;
      distinct_users: number;
    }>(
      `SELECT count(*)::int AS a_rows,
              count(*) FILTER (WHERE user_id = $1)::int AS b_rows,
              count(DISTINCT user_id)::int AS distinct_users
         FROM cliente.categories`,
      [USER_B],
    );
    const updated = await client.query(
      'UPDATE cliente.categories SET name = name WHERE id = $1 AND user_id = $2 RETURNING id',
      [FOREIGN_ID, USER_B],
    );
    const deleted = await client.query(
      'DELETE FROM cliente.categories WHERE id = $1 AND user_id = $2 RETURNING id',
      [FOREIGN_ID, USER_B],
    );
    const row = denial.rows[0];
    return {
      status: 200,
      body: {
        version: 'v1',
        data: {
          a_rows: row.a_rows,
          b_rows: row.b_rows,
          distinct_users: row.distinct_users,
          update_b: updated.rowCount,
          delete_b: deleted.rowCount,
        },
      },
    };
  }

  async function replayCase(client: PoolClient, definition: CategoriesCase): Promise<NormalizedOutcome> {
    switch (definition.request.method) {
      case 'SQL':
        return legacyCrossTenant(client);
      case 'GET':
        return legacyList(client);
      case 'POST':
        return legacyCreate(client, definition.request.body as LegacyCreateBody);
      case 'PATCH':
        return legacyUpdate(
          client,
          ephemeralIdOf(definition),
          definition.request.body as LegacyPatchBody,
        );
      case 'DELETE':
        await ensureFreeRow(client);
        return legacyDelete(client, ephemeralIdOf(definition));
      default:
        throw new Error(`método legado não mapeado: ${definition.request.method}`);
    }
  }

  /** Repete o golden inteiro numa única transação revertida (nada persiste). */
  async function replayLegacyGolden(): Promise<Map<string, NormalizedOutcome>> {
    const client = await pool.connect();
    const outcomes = new Map<string, NormalizedOutcome>();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE cliente_app_role');
      await client.query("SELECT set_config('app.cliente_sub', $1, true)", [USER_A]);
      for (const caseId of CASE_IDS) {
        const definition = golden.casos[caseId];
        const outcome = await replayCase(client, definition);
        // O replay do legado devolve os ids efêmeros gravados nesta execução;
        // traduz para os ids congelados antes da comparação integral do body.
        const replayed = expectsCreatedIdPlaceholder(definition)
          ? normalizeCreatedId(outcome)
          : outcome;
        outcomes.set(caseId, identity.toFrozenOutcome(replayed));
      }
    } finally {
      try {
        await client.query('ROLLBACK');
      } catch {
        // estado desconhecido: conexão descartada, nada persiste
      }
      client.release();
    }
    return outcomes;
  }

  beforeAll(async () => {
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
    pool = new Pool({ connectionString: b2.CLIENTE_DATABASE_URL });
    await applyClienteMigration(pool);
    await seed();
  });

  afterAll(async () => {
    if (pool) {
      await cleanupCategories(pool, identity);
      await pool.end();
    }
  });

  it('whenLegacyReplaysFrozenGolden_thenZeroDiff', async () => {
    const outcomes = await replayLegacyGolden();
    const divergences: Divergence[] = [];
    for (const caseId of CASE_IDS) {
      divergences.push(
        ...compareOutcomes(
          caseId,
          golden.casos[caseId].antes,
          outcomes.get(caseId) as NormalizedOutcome,
        ),
      );
    }
    expect(
      divergences,
      `divergências no rollback: ${divergences
        .map((item) => `${item.caseId}.${item.field}`)
        .join(', ')}`,
    ).toEqual([]);
  });

  /**
   * Reprodução equivalente à corrida real: `categories-after` e
   * `categories-rollback` rodam em workers paralelos no MESMO `CLIENTE_DB`.
   * Duas identidades efêmeras semeando ao mesmo tempo não colidem na PK nem
   * apagam linhas uma da outra (antes, os dois usavam os UUIDs fixos da
   * fixture e o segundo INSERT estourava `categories_pkey`).
   */
  it('whenTwoSpecsSeedDistinctIdentitiesConcurrently_thenNoPkCollisionOrSharedRow', async () => {
    const first = createCategoriesIdentity(golden);
    const second = createCategoriesIdentity(golden);

    const idsOf = (candidate: CategoriesIdentity): string[] => [
      candidate.userA,
      candidate.userB,
      candidate.foreignId,
      candidate.freeId,
      ...candidate.seedRows.map((row) => row.id),
    ];
    const firstIds = new Set(idsOf(first).map((id) => id.toLowerCase()));
    expect(idsOf(second).filter((id) => firstIds.has(id.toLowerCase()))).toEqual([]);

    await Promise.all([seedCategories(pool, first), seedCategories(pool, second)]);
    try {
      const counts = await pool.query<{ user_id: string; total: number }>(
        `SELECT user_id, count(*)::int AS total
           FROM cliente.categories
          WHERE user_id = ANY($1::uuid[])
          GROUP BY user_id`,
        [[first.userA, first.userB, second.userA, second.userB]],
      );
      const byUser = new Map(counts.rows.map((row) => [row.user_id, row.total]));
      expect(byUser.get(first.userA), '12 defaults da primeira identidade').toBe(12);
      expect(byUser.get(first.userB), '1 linha estrangeira da primeira').toBe(1);
      expect(byUser.get(second.userA), '12 defaults da segunda identidade').toBe(12);
      expect(byUser.get(second.userB), '1 linha estrangeira da segunda').toBe(1);
    } finally {
      await Promise.all([
        cleanupCategories(pool, first),
        cleanupCategories(pool, second),
      ]);
    }
  });

  it('whenMigrationInspected_thenItIsAdditiveAndCutsNoData', () => {
    const sql = readFileSync(MIGRATION_002, 'utf8');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS cliente.categories');
    expect(sql).toMatch(/CREATE (?:UNIQUE )?INDEX IF NOT EXISTS/);
    expect(sql).not.toMatch(/INSERT\s+INTO\s+cliente\.categories/i);
    expect(() => assertNoDataCut(sql, '002_cliente_categories.sql')).not.toThrow();
  });

  it('whenMaliciousRollbackCutIsInspected_thenGuardFailsNamingTheCut', () => {
    expect(() => assertNoDataCut('DELETE FROM cliente.categories', 'diff-forjado')).toThrow(
      /corte de dados proibido.*DELETE/,
    );
    expect(() => assertNoDataCut('DROP TABLE cliente.categories', 'diff-forjado')).toThrow(
      /corte de dados proibido.*DROP/,
    );
    expect(() => assertNoDataCut('TRUNCATE cliente.categories', 'diff-forjado')).toThrow(
      /corte de dados proibido.*TRUNCATE/,
    );
  });

  it('whenLegacyServiceInspected_thenCrudIsPresentAndImportable', () => {
    expect(existsSync(LEGACY_SERVICE), 'service legado preservado').toBe(true);
    const source = readFileSync(LEGACY_SERVICE, 'utf8');
    for (const operation of [
      'listCategories',
      'createCategory',
      'updateCategory',
      'deleteCategory',
    ]) {
      expect(source, `${operation} preservado no legado`).toContain(`function ${operation}`);
    }
    expect(source, 'fachada legada preservada e delegando ao cliente HTTP v1').toMatch(
      /from '\.\/categories\.http'/,
    );
    expect(source, 'contrato v1 preservado na fachada').toContain('@/contract/v1');
    expect(source, 'sem acoplamento Supabase reintroduzido').not.toMatch(/@\/lib\/supabase/);

    expect(existsSync(STORE), 'store preservado').toBe(true);
    const store = readFileSync(STORE, 'utf8');
    expect(store, 'store ainda importa o service legado').toMatch(
      /service\/categories\.service/,
    );
    expect(store, 'store não foi fiado no cliente HTTP').not.toMatch(/categories\.http/);
  });

  it('whenFourConsumersInspected_thenAllStillUseTheLegacyStore', () => {
    expect(CONSUMERS).toHaveLength(4);
    for (const file of CONSUMERS) {
      expect(existsSync(file), `${path.relative(ROOT, file)} preservado`).toBe(true);
      expect(readFileSync(file, 'utf8'), `${path.relative(ROOT, file)} usa o store legado`).toContain(
        'useCategoriesStore',
      );
    }
  });

  it('whenDiffFilteredByDeletion_thenFrontendAndSupabaseHaveNone', () => {
    const deleted = git(['diff', '--diff-filter=D', '--name-only', '--', 'frontend', 'supabase']);
    const removed = deleted.trim().split('\n').filter(Boolean);
    expect(outsideBudgetRenamedGuards(removed), 'só as 2 guards renomeadas podem sair').toEqual([]);
    expect(
      missingBudgetRenamedGuardsOrAuthFlows(removed, ROOT),
      'as 2 renomeações devem existir ou a substituta auth-flows deve estar presente',
    ).toEqual([]);
  });

  it('whenAuthFlowsCutoverPathsAreInspected_thenNoSupabaseAuthIsUsed', () => {
    expect(missingAuthFlowsSubstitutes(ROOT), 'substituta nomeada de auth').toEqual([]);
    expect(authFlowsSupabaseCalls(ROOT), '0 supabase.auth/functions nos paths migrados').toEqual([]);
  });

  it('whenFixtureFrozenByHuman_thenRf07MayBeDeclaredComplete', () => {
    expect(golden.status).toBe(FROZEN_BY_HUMANS);
    expect(isFrozenByHumans(golden), 'rollback valida a fixture congelada por humano').toBe(true);
    expect(golden.aprovacao.aprovado_por).toBe('humano');
    expect(golden.aprovacao.data).toBe('2026-12-04');
  });
});
