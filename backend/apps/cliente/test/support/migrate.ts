import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Pool, PoolClient } from 'pg';

const MIGRATION = path.resolve(process.cwd(), 'migrations/001_cliente_auth.sql');
const CATEGORIES_MIGRATION = path.resolve(
  process.cwd(),
  'migrations/002_cliente_categories.sql',
);
const ACCOUNTS_MIGRATION = path.resolve(
  process.cwd(),
  'migrations/003_cliente_accounts.sql',
);
const TRANSACTIONS_MIGRATION = path.resolve(
  process.cwd(),
  'migrations/004_cliente_transactions.sql',
);
const TRANSACTIONS_WRITE_MIGRATION = path.resolve(
  process.cwd(),
  'migrations/005_cliente_transactions_escrita.sql',
);
const ACCOUNTS_FRONTEND_MIGRATION = path.resolve(
  process.cwd(),
  'migrations/006_cliente_accounts_frontend.sql',
);
const TRANSFER_MIGRATION = path.resolve(
  process.cwd(),
  'migrations/007_cliente_transferencia.sql',
);
const CARDS_MIGRATION = path.resolve(process.cwd(), 'migrations/008_cliente_cards.sql');
const RULES_MIGRATION = path.resolve(process.cwd(), 'migrations/017_cliente_rules.sql');

/** Três arquivos de teste aplicam o mesmo DDL em paralelo; lock de sessão evita corrida. */
export const CLIENTE_MIGRATION_LOCK_KEY = 881234567;

/** Nome do registro da migration versionada no guard de teste. */
export const CLIENTE_MIGRATION_NAME = '001_cliente_auth.sql';
export const CLIENTE_CATEGORIES_MIGRATION_NAME = '002_cliente_categories.sql';
export const CLIENTE_ACCOUNTS_MIGRATION_NAME = '003_cliente_accounts.sql';
export const CLIENTE_TRANSACTIONS_MIGRATION_NAME = '004_cliente_transactions.sql';
export const CLIENTE_TRANSACTIONS_WRITE_MIGRATION_NAME =
  '005_cliente_transactions_escrita.sql';
export const CLIENTE_ACCOUNTS_FRONTEND_MIGRATION_NAME =
  '006_cliente_accounts_frontend.sql';
export const CLIENTE_TRANSFER_MIGRATION_NAME = '007_cliente_transferencia.sql';
export const CLIENTE_CARDS_MIGRATION_NAME = '008_cliente_cards.sql';
export const CLIENTE_RULES_MIGRATION_NAME = '017_cliente_rules.sql';

/**
 * Tabela de controle do guard de teste. O prefixo `__test_` deixa explícito que
 * não é schema de produção: só existe no banco de teste (B2) para evitar
 * reaplicar o mesmo DDL a cada `beforeAll` de cada arquivo.
 */
export const TEST_MIGRATIONS_TABLE = 'cliente.__test_migrations';

/** SHA-256 estável do SQL aplicado; é a chave de versão do guard. */
export function hashSql(sql: string): string {
  return createHash('sha256').update(sql).digest('hex');
}

/**
 * Remove o controle de transação de topo do arquivo (`BEGIN;`/`COMMIT;` sozinhos
 * na linha, com espaços ou comentário `-- ...` no sufixo) para que
 * `applyClienteSql` seja o único dono da transação. O `BEGIN` interno de blocos
 * `DO $$ ... $$` não casa (não tem `;` na mesma linha). `\r\n`/`\r` são
 * normalizados para `\n` antes do strip.
 */
export function stripOuterTransaction(sql: string): string {
  return sql
    .replace(/\r\n?/g, '\n')
    .replace(/^[ \t]*BEGIN[ \t]*;[ \t]*(?:--[^\n]*)?$/gim, '')
    .replace(/^[ \t]*COMMIT[ \t]*;[ \t]*(?:--[^\n]*)?$/gim, '');
}

/** Erro de limpeza que deve destruir o client no release, sem mascarar o original. */
export interface MigrationLockState {
  releaseError?: Error;
}

/**
 * Executa `work` sob o advisory lock de sessão compartilhado por todas as
 * suítes que tocam o catálogo de `CLIENTE_DB`.
 *
 * DDL como `CREATE ROLE`/`CREATE SCHEMA` grava catálogo global (`pg_authid`,
 * `pg_namespace`); rodar fora do lock junto da migration (que cria
 * `cliente_app_role` e schema sob transação) levou a `deadlock detected` por
 * ordem de lock de catálogo. Serializar pelo mesmo lock elimina a corrida sem
 * retry nem sleep.
 *
 * - O erro de `work` é o erro ORIGINAL: falha de `unlock` em voo não o substitui.
 * - Se o `unlock` falhar sem erro anterior, o client é destruído
 *   (`release(error)`), não reutilizado.
 * - `state.releaseError` permite que `work` sinalize estado desconhecido para o
 *   `release` (ex.: `ROLLBACK` falho) sem trocar o erro lançado.
 */
export async function withClienteMigrationLock<T>(
  pool: Pool,
  work: (client: PoolClient, state: MigrationLockState) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  const state: MigrationLockState = {};
  let failed = false;
  try {
    await client.query('SELECT pg_advisory_lock($1)', [CLIENTE_MIGRATION_LOCK_KEY]);
    return await work(client, state);
  } catch (error) {
    failed = true;
    throw error;
  } finally {
    try {
      await client.query('SELECT pg_advisory_unlock($1)', [CLIENTE_MIGRATION_LOCK_KEY]);
    } catch (error) {
      if (!state.releaseError) state.releaseError = error as Error;
      // Com erro original em voo, a falha do unlock não pode mascarar o DDL.
      if (!failed) throw error;
    } finally {
      client.release(state.releaseError);
    }
  }
}

/**
 * Executa `work` em transação explícita, preservando o erro ORIGINAL do DDL.
 *
 * - O erro do DDL é o erro ORIGINAL: o `ROLLBACK` de limpeza nunca o substitui
 *   (era a causa de `current transaction is aborted` no `pg_advisory_unlock`).
 * - Se o `ROLLBACK` falhar, a conexão está em estado desconhecido: o erro do
 *   `ROLLBACK` vai para `release(error)` (destrói o client), mas o erro
 *   original continua sendo o lançado.
 */
async function runInTransaction(
  client: PoolClient,
  state: MigrationLockState,
  work: (client: PoolClient) => Promise<void>,
): Promise<void> {
  await client.query('BEGIN');
  try {
    await work(client);
    await client.query('COMMIT');
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      // Estado desconhecido: destrói o client no release, sem mascarar o DDL.
      state.releaseError = rollbackError as Error;
    }
    throw error;
  }
}

/** Garante a tabela de controle uma única vez; DDL só quando ela não existe. */
async function ensureGuardTable(client: PoolClient): Promise<void> {
  const existing = await client.query<{ reg: string | null }>(
    `SELECT to_regclass('${TEST_MIGRATIONS_TABLE}') AS reg`,
  );
  if (existing.rows[0]?.reg) return;
  await client.query(`
    CREATE SCHEMA IF NOT EXISTS cliente;
    CREATE TABLE IF NOT EXISTS ${TEST_MIGRATIONS_TABLE} (
      name text PRIMARY KEY,
      hash text NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now()
    );
  `);
}

/**
 * Aplica um lote de DDL sob advisory lock de sessão e transação explícita
 * (sem guard de versão; SQL arbitrário).
 *
 * A conexão nunca volta ao pool com transação abortada.
 */
export async function applyClienteSql(pool: Pool, sql: string): Promise<void> {
  await withClienteMigrationLock(pool, async (client, state) => {
    await runInTransaction(client, state, async (tx) => {
      await tx.query(sql);
    });
  });
}

/**
 * Aplica `sql` somente se o hash registrado para `name` for diferente do atual,
 * tudo sob o mesmo advisory lock e na mesma transação da aplicação.
 *
 * Motivo: cada `beforeAll` reexecutava o DDL completo. O lock serializa as
 * migrations entre si, mas o DDL re-executado por um worker (AccessExclusive
 * `credenciais`→`refresh_tokens`) invertia a ordem com queries de auth de outro
 * worker (AccessShare `refresh_tokens`→`credenciais`), gerando deadlock. Com o
 * hash já registrado, não há DDL concorrente para inverter locks.
 */
export async function applyGuardedSql(
  pool: Pool,
  name: string,
  sql: string,
): Promise<void> {
  const hash = hashSql(sql);
  await withClienteMigrationLock(pool, async (client, state) => {
    await ensureGuardTable(client);
    const recorded = await client.query<{ hash: string }>(
      `SELECT hash FROM ${TEST_MIGRATIONS_TABLE} WHERE name = $1`,
      [name],
    );
    if (recorded.rows[0]?.hash === hash) return;

    await runInTransaction(client, state, async (tx) => {
      await tx.query(sql);
      await tx.query(
        `INSERT INTO ${TEST_MIGRATIONS_TABLE} (name, hash, applied_at)
         VALUES ($1, $2, now())
         ON CONFLICT (name) DO UPDATE SET hash = EXCLUDED.hash, applied_at = now()`,
        [name, hash],
      );
    });
  });
}

export async function applyClienteMigration(pool: Pool): Promise<void> {
  const sql = stripOuterTransaction(readFileSync(MIGRATION, 'utf8'));
  await applyGuardedSql(pool, CLIENTE_MIGRATION_NAME, sql);
  await applyClienteCategoriesMigration(pool);
  await applyClienteAccountsMigration(pool);
  await applyClienteTransactionsMigration(pool);
  await applyClienteTransactionsWriteMigration(pool);
  await applyClienteAccountsFrontendMigration(pool);
  await applyClienteTransferMigration(pool);
}

/** ADR-001 RF-04 — `cliente.categories` versionada (002), pelo mesmo guard. */
export async function applyClienteCategoriesMigration(pool: Pool): Promise<void> {
  const sql = stripOuterTransaction(readFileSync(CATEGORIES_MIGRATION, 'utf8'));
  await applyGuardedSql(pool, CLIENTE_CATEGORIES_MIGRATION_NAME, sql);
}

/** ADR-001 NFR-02 — enablement C2 de `cliente.accounts` (003), pelo mesmo guard. */
export async function applyClienteAccountsMigration(pool: Pool): Promise<void> {
  const sql = stripOuterTransaction(readFileSync(ACCOUNTS_MIGRATION, 'utf8'));
  await applyGuardedSql(pool, CLIENTE_ACCOUNTS_MIGRATION_NAME, sql);
}

/** ADR-001 RF-01 — DDL de `cliente.transactions` (004), pelo mesmo guard. */
export async function applyClienteTransactionsMigration(pool: Pool): Promise<void> {
  const sql = stripOuterTransaction(readFileSync(TRANSACTIONS_MIGRATION, 'utf8'));
  await applyGuardedSql(pool, CLIENTE_TRANSACTIONS_MIGRATION_NAME, sql);
}

/** ADR-001 (escrita) RF-05 — saldo em accounts + grants/policy (005). */
export async function applyClienteTransactionsWriteMigration(pool: Pool): Promise<void> {
  const sql = stripOuterTransaction(readFileSync(TRANSACTIONS_WRITE_MIGRATION, 'utf8'));
  await applyGuardedSql(pool, CLIENTE_TRANSACTIONS_WRITE_MIGRATION_NAME, sql);
}

/** ADR-001 (accounts frontend) RF-02 — 8 colunas + índice de lista (006). */
export async function applyClienteAccountsFrontendMigration(pool: Pool): Promise<void> {
  const sql = stripOuterTransaction(readFileSync(ACCOUNTS_FRONTEND_MIGRATION, 'utf8'));
  await applyGuardedSql(pool, CLIENTE_ACCOUNTS_FRONTEND_MIGRATION_NAME, sql);
}

/** ADR-001 (transferência) RF-01 — `split_group_id` + índice parcial (007). */
export async function applyClienteTransferMigration(pool: Pool): Promise<void> {
  const sql = stripOuterTransaction(readFileSync(TRANSFER_MIGRATION, 'utf8'));
  await applyGuardedSql(pool, CLIENTE_TRANSFER_MIGRATION_NAME, sql);
}

/**
 * ADR-001 cards-invoices-nest RF-03/RF-07 — aplicada SOMENTE pelas suítes de
 * cartões: a `004` tem asserção de 12 colunas e suítes de outras fatias ainda
 * conferem o schema ponto-no-tempo. A `008` roda depois da `007`, sem editar
 * nenhuma migration aplicada.
 */
export async function applyCardsMigration(pool: Pool): Promise<void> {
  const sql = stripOuterTransaction(readFileSync(CARDS_MIGRATION, 'utf8'));
  await applyGuardedSql(pool, CLIENTE_CARDS_MIGRATION_NAME, sql);
}

/**
 * ADR-001 fatia 6 (D-05) — `cliente.rules` (017), aplicada pelas suítes de
 * regras: `applyClienteMigration` permanece ponto-no-tempo e não a inclui.
 */
export async function applyRulesMigration(pool: Pool): Promise<void> {
  const sql = stripOuterTransaction(readFileSync(RULES_MIGRATION, 'utf8'));
  await applyGuardedSql(pool, CLIENTE_RULES_MIGRATION_NAME, sql);
}
