import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { Pool, type PoolClient } from 'pg';
import {
  DRAFT,
  assertCaptureContext,
  type CategoriesCase,
  type CategoriesFixture,
} from './categories-golden-support';

/**
 * RF-06 — captura do golden "antes" na superfície SQL/REST legada, SEMPRE sob
 * `SET LOCAL ROLE authenticated` + `set_config('request.jwt.claim.sub', ...)`.
 * A conexão de captura vem de env de teste NÃO versionada
 * (`CATEGORIES_GOLDEN_DSN`); nenhuma variável nova entra em `env.schema.ts`.
 *
 * A fixture nasce `status: draft`; congelar exige revisão humana (nunca neste
 * script). Todos os casos rodam em `BEGIN ... ROLLBACK`; nada persiste.
 */
const USER_A = '00000000-0000-4000-8000-0000000000a1';
const USER_B = '00000000-0000-4000-8000-0000000000b1';

interface CategoryRow {
  id: string;
  name: string;
  type: string;
  color_hex: string | null;
}

interface V1Category {
  id: string;
  name: string;
  type: string;
  color: string | null;
  usageCount: number;
}

function toV1(row: CategoryRow, usageCount = 0): V1Category {
  return {
    id: row.id,
    name: row.name,
    type: row.type === 'income' ? 'income' : 'expense',
    color: row.color_hex ?? null,
    usageCount,
  };
}

async function setClaim(client: PoolClient, sub: string): Promise<void> {
  await client.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [sub]);
}

async function firstCategoryOf(client: PoolClient, userId: string): Promise<CategoryRow> {
  const result = await client.query<CategoryRow>(
    `SELECT id, name, type, color_hex
       FROM public.categories
      WHERE user_id = $1
      ORDER BY name ASC
      LIMIT 1`,
    [userId],
  );
  return result.rows[0];
}

async function usageFor(
  client: PoolClient,
  userId: string,
  ids: string[],
): Promise<Map<string, number>> {
  if (ids.length === 0) return new Map();
  const result = await client.query<{ category_id: string; n: number }>(
    `SELECT category_id, count(*)::int AS n
       FROM public.transactions
      WHERE user_id = $1 AND category_id = ANY($2::uuid[])
      GROUP BY category_id`,
    [userId, ids],
  );
  return new Map(result.rows.map((row) => [row.category_id, row.n]));
}

async function runCases(
  client: PoolClient,
): Promise<{ cases: Record<string, CategoriesCase>; naoCapturados: Record<string, string> }> {
  const cases: Record<string, CategoriesCase> = {};

  // 1) Negação cross-tenant (SQL, ainda sem inserções do draft).
  // O id de B é descoberto sob o claim de B; a tentativa de acesso roda sob A,
  // que é onde a policy deve negar (a RLS esconde a linha, não vaza o id).
  await setClaim(client, USER_B);
  const bRow = await firstCategoryOf(client, USER_B);
  await setClaim(client, USER_A);
  const denial = await client.query<{
    a_rows: number;
    b_rows: number;
    users: number;
  }>(
    `SELECT count(*)::int AS a_rows,
            count(*) FILTER (WHERE user_id = $1)::int AS b_rows,
            count(DISTINCT user_id)::int AS users
       FROM public.categories`,
    [USER_B],
  );
  const updatedB = await client.query(
    'UPDATE public.categories SET name = name WHERE id = $1 AND user_id = $2 RETURNING id',
    [bRow.id, USER_B],
  );
  const deletedB = await client.query(
    'DELETE FROM public.categories WHERE id = $1 AND user_id = $2 RETURNING id',
    [bRow.id, USER_B],
  );
  cases['negacao cross-tenant'] = {
    request: { method: 'SQL', path: 'public.categories', token: 'owner' },
    antes: {
      status: 200,
      body: {
        version: 'v1',
        data: {
          a_rows: denial.rows[0].a_rows,
          b_rows: denial.rows[0].b_rows,
          distinct_users: denial.rows[0].users,
          update_b: updatedB.rowCount,
          delete_b: deletedB.rowCount,
        },
      },
    },
  };

  // 2) Listar próprio (PostgREST SELECT + contagens em lote).
  const own = await client.query<CategoryRow>(
    `SELECT id, name, type, color_hex
       FROM public.categories
      WHERE user_id = $1
      ORDER BY name ASC`,
    [USER_A],
  );
  const counts = await usageFor(client, USER_A, own.rows.map((row) => row.id));
  cases['listar próprio'] = {
    request: { method: 'GET', path: '/categories', token: 'owner' },
    antes: {
      status: 200,
      body: {
        version: 'v1',
        data: own.rows.map((row) => toV1(row, counts.get(row.id) ?? 0)),
      },
    },
  };

  // 3) Criar válido (id gerado pelo banco é normalizado no draft).
  const created = await client.query<CategoryRow>(
    `INSERT INTO public.categories (user_id, name, type, color_hex)
     VALUES ($1, 'Golden Criada', 'expense', 'ff0808')
     RETURNING id, name, type, color_hex`,
    [USER_A],
  );
  cases['criar válido'] = {
    request: {
      method: 'POST',
      path: '/categories',
      token: 'owner',
      body: { name: 'Golden Criada', type: 'expense', color: 'ff0808' },
    },
    antes: {
      status: 201,
      body: {
        version: 'v1',
        data: { ...toV1(created.rows[0]), id: '<CREATED_ID>' },
      },
    },
  };

  // 4) Atualizar próprio (linha de A).
  const current = await firstCategoryOf(client, USER_A);
  const updated = await client.query<CategoryRow>(
    `UPDATE public.categories
        SET name = 'Golden Atualizada'
      WHERE id = $1 AND user_id = $2
      RETURNING id, name, type, color_hex`,
    [current.id, USER_A],
  );
  cases['atualizar próprio'] = {
    request: {
      method: 'PATCH',
      path: `/categories/${current.id}`,
      token: 'owner',
      body: { name: 'Golden Atualizada' },
    },
    antes: { status: 200, body: { version: 'v1', data: toV1(updated.rows[0]) } },
  };

  // 5) Atualizar estrangeiro (guard SELECT de A não encontra a linha de B).
  const foreign = await client.query(
    'UPDATE public.categories SET name = name WHERE id = $1 AND user_id = $2 RETURNING id',
    [bRow.id, USER_A],
  );
  cases['atualizar estrangeiro'] = {
    request: {
      method: 'PATCH',
      path: `/categories/${bRow.id}`,
      token: 'owner',
      body: { name: 'Invadida' },
    },
    antes: {
      status: 404,
      body: { message: 'category-not-found', error: 'Not Found', statusCode: 404 },
    },
  };
  if (foreign.rowCount !== 0) throw new Error('guarda de dono falhou na captura');

  // 6) Excluir sem uso. Id fixo do draft para o path não variar entre capturas.
  const free = await client.query<{ id: string }>(
    `INSERT INTO public.categories (id, user_id, name, type)
     VALUES ('00000000-0000-4000-8000-0000000000f1', $1, 'Golden Livre', 'expense')
     RETURNING id`,
    [USER_A],
  );
  const removed = await client.query(
    'DELETE FROM public.categories WHERE id = $1 AND user_id = $2 RETURNING id',
    [free.rows[0].id, USER_A],
  );
  if (removed.rowCount !== 1) throw new Error('exclusão sem uso falhou na captura');
  cases['excluir sem uso'] = {
    request: {
      method: 'DELETE',
      path: `/categories/${free.rows[0].id}`,
      token: 'owner',
    },
    antes: { status: 204, body: {} },
  };

  // 7) Excluir com uso — NÃO capturado neste draft. A semeadura de
  // `public.transactions` sob `authenticated` esbarra no trigger
  // `enforce_tenant_quota` (`quota-tenant-missing`), e semear por outra role
  // seria baseline falsa. O caso fica declaradamente BLOCKED, sem inventar
  // outcome; a borda Nest o cobre com DDL de teste em `cliente.transactions`.
  const naoCapturados = {
    'excluir com uso':
      'BLOCKED: inserir public.transactions sob authenticated falha em enforce_tenant_quota (quota-tenant-missing); sem seed legítimo, nenhum outcome é forjado. Coberto na borda por categories-delete.spec.ts.',
  };

  return { cases, naoCapturados };
}

export interface CaptureResult {
  fixture: CategoriesFixture;
  context: { currentUser: string; bypassRls: boolean };
}

export async function captureBefore(dsn: string): Promise<CaptureResult> {
  const pool = new Pool({ connectionString: dsn });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL ROLE authenticated');
    const identity = await client.query<{ current_user: string; bypass: boolean }>(
      `SELECT current_user,
              (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user) AS bypass`,
    );
    const currentUser = identity.rows[0].current_user;
    const bypassRls = identity.rows[0].bypass;
    assertCaptureContext(currentUser, bypassRls);

    const { cases: casos, naoCapturados } = await runCases(client);
    await client.query('ROLLBACK');

    const fixture: CategoriesFixture = {
      fixtureVersion: '1.0',
      status: DRAFT,
      escopo:
        'Golden "antes" da borda `categories` (RF-06), capturado sob SET LOCAL ROLE authenticated + claim. Cobre listar/criar/atualizar/excluir e negação cross-tenant; o "depois" é a borda Nest contra cliente.categories.',
      contexto:
        "SET LOCAL ROLE authenticated + set_config('request.jwt.claim.sub', <sub>, true)",
      normalizacao: {
        comparados: ['status', 'body'],
        normalizados: ['host', 'path', 'headers'],
        excluidos: {
          headers: 'fora do conjunto decidido; não são eixos de divergência',
          host: 'PostgREST e Nest diferem por construção',
          path: 'path legado e rota v1 diferem por construção',
          parent_id: 'fora da v1 (modelo plano, D6)',
          icon_code: 'fora da v1',
          spending_limit_cents: 'fora da v1',
          created_at: 'fora da v1',
          user_id: 'fora da v1; dono vem do token',
          created_id:
            'id gerado pelo banco no caso "criar válido"; placeholder <CREATED_ID> no draft, sujeito à aprovação humana',
        },
      },
      aprovacao: {
        aprovado_por: null,
        data: null,
        artefato: null,
        pendencia:
          'draft: capturado sob authenticated+claim, mas ainda não revisado/congelado por humano; nenhum PASS de RF-06 é afirmado',
      },
      placeholders: {
        USER_A: '<dono do token; fixture local 00000000-0000-4000-8000-0000000000a1>',
        USER_B: '<outro dono; fixture local 00000000-0000-4000-8000-0000000000b1>',
        CREATED_ID: '<id gerado no insert do caso criar válido>',
      },
      casos,
      nao_capturados: naoCapturados,
    };

    return { fixture, context: { currentUser, bypassRls } };
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // estado desconhecido: o erro original continua sendo o lançado
    }
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

async function main(): Promise<void> {
  const dsn = process.env.CATEGORIES_GOLDEN_DSN;
  if (!dsn) {
    process.stderr.write(
      'BLOCKED: CATEGORIES_GOLDEN_DSN ausente; fixture draft não foi recapturada.\n',
    );
    process.exitCode = 2;
    return;
  }
  const { fixture, context } = await captureBefore(dsn);
  const target = path.resolve(process.cwd(), 'apps/cliente/test/golden/categories-before.fixture.json');
  writeFileSync(target, `${JSON.stringify(fixture, null, 2)}\n`);
  process.stdout.write(
    `golden draft capturado em ${target} (current_user=${context.currentUser}, bypass=${context.bypassRls})\n`,
  );
}

if (require.main === module) {
  void main();
}
