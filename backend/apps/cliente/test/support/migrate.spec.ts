import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { loadB2Env } from './b2-gate';
import {
  applyClienteMigration,
  applyClienteSql,
  applyGuardedSql,
  hashSql,
  stripOuterTransaction,
  withClienteMigrationLock,
} from './migrate';

/**
 * G1 — `applyClienteMigration` não pode mascarar o erro real do DDL:
 * um pool envenenado com transação abortada faz toda aplicação seguinte falhar
 * com `current transaction is aborted, commands ignored until end of transaction block`.
 * Estes testes provam o erro original, a conexão devolvida limpa e a serialização
 * por advisory lock entre conexões concorrentes.
 */
const ERROR_PROBE = 'cliente.__migrate_error_probe';
const RACE_PROBE = 'cliente.__migrate_race_probe';

// Guard de versão: nome/hash únicos por execução para o DB persistente. Tabelas
// com pid no nome evitam colisão entre workers e mantêm a prova de skip real.
const RUN_ID = `${process.pid}-${Date.now()}`;
const GUARD_SKIP_NAME = `spec-guard-skip-${RUN_ID}`;
const GUARD_SKIP_TABLE = `cliente.__migrate_guard_skip_${process.pid}`;
const GUARD_REAPPLY_NAME = `spec-guard-reapply-${RUN_ID}`;
const GUARD_REAPPLY_TABLE = `cliente.__migrate_guard_reapply_${process.pid}`;

const env = loadB2Env();
let pool: Pool;

beforeAll(async () => {
  expect(env.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
  pool = new Pool({ connectionString: env.CLIENTE_DATABASE_URL });
  // Idempotência da migration real: a 2ª aplicação (hash já registrado) não lança.
  await applyClienteMigration(pool);
  await applyClienteMigration(pool);
  await pool.query(`DROP TABLE IF EXISTS ${GUARD_SKIP_TABLE}`);
  await pool.query(`DROP TABLE IF EXISTS ${GUARD_REAPPLY_TABLE}`);
});

afterAll(async () => {
  if (!pool) return;
  await pool.query(`DROP TABLE IF EXISTS ${ERROR_PROBE}`);
  await pool.query(`DROP TABLE IF EXISTS ${RACE_PROBE}`);
  await pool.query(`DROP TABLE IF EXISTS ${GUARD_SKIP_TABLE}`);
  await pool.query(`DROP TABLE IF EXISTS ${GUARD_REAPPLY_TABLE}`);
  await pool.query('DELETE FROM cliente.__test_migrations WHERE name = ANY($1::text[])', [
    [GUARD_SKIP_NAME, GUARD_REAPPLY_NAME],
  ]);
  await pool.end();
});

describe('applyClienteMigration — erro original e concorrência (G1)', () => {
  it('whenDdlFails_thenOriginalErrorPropagatesAndConnectionIsReusable', async () => {
    const badSql = [
      `CREATE TABLE IF NOT EXISTS ${ERROR_PROBE} (id int);`,
      `SELECT no_such_column FROM ${ERROR_PROBE};`,
    ].join('\n');

    let captured: unknown;
    try {
      await applyClienteSql(pool, badSql);
    } catch (error) {
      captured = error;
    }

    expect(captured, 'DDL inválido deve rejeitar').toBeInstanceOf(Error);
    const failure = captured as { code?: string; message: string };
    expect(failure.code, 'erro original do DDL (undefined_column)').toBe('42703');
    expect(failure.message).toContain('no_such_column');
    expect(
      failure.message,
      'unlock em transação abortada não pode substituir o erro original',
    ).not.toContain('current transaction is aborted');

    // Conexão devolvida limpa: a mesma pool responde após a falha.
    const alive = await pool.query<{ ok: number }>('SELECT 1 AS ok');
    expect(alive.rows[0].ok).toBe(1);

    // ROLLBACK: a tabela criada no mesmo lote não sobrevive.
    const created = await pool.query<{ reg: string | null }>(
      `SELECT to_regclass('${ERROR_PROBE}') AS reg`,
    );
    expect(created.rows[0].reg, 'DDL parcial não pode persistir').toBeNull();
  });

  it('whenThreeConnectionsApplySameDdlConcurrently_thenSerializedAndIdempotent', async () => {
    const ddl = [
      `CREATE TABLE IF NOT EXISTS ${RACE_PROBE} (id int);`,
      `CREATE UNIQUE INDEX IF NOT EXISTS __migrate_race_probe_id_idx ON ${RACE_PROBE} (id);`,
    ].join('\n');

    await Promise.all([
      applyClienteSql(pool, ddl),
      applyClienteSql(pool, ddl),
      applyClienteSql(pool, ddl),
    ]);

    const table = await pool.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'cliente' AND c.relname = '__migrate_race_probe' AND c.relkind = 'r'",
    );
    expect(table.rows[0].n, 'tabela criada exatamente uma vez').toBe(1);

    const indexes = await pool.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM pg_indexes WHERE schemaname = 'cliente' AND indexname = '__migrate_race_probe_id_idx'",
    );
    expect(indexes.rows[0].n, 'índice criado exatamente uma vez').toBe(1);
  });

  /**
   * Guard de versão (determinismo): DDL já aplicado com o mesmo hash não pode
   * ser reexecutado. A prova é não vaciosa: o mesmo SQL, sem `IF NOT EXISTS`,
   * falha com `42P07` se rodado de novo por `applyClienteSql`; a segunda
   * chamada guardada só termina sem erro porque o DDL foi pulado de fato.
   */
  it('whenSameSqlAppliedTwice_thenSecondRunSkipsDdl', async () => {
    const ddl = `CREATE TABLE ${GUARD_SKIP_TABLE} (id int);`;

    await applyGuardedSql(pool, GUARD_SKIP_NAME, ddl);

    const created = await pool.query<{ reg: string | null }>(
      `SELECT to_regclass('${GUARD_SKIP_TABLE}') AS reg`,
    );
    expect(created.rows[0].reg, 'primeira execução aplica o DDL').not.toBeNull();

    const recorded = await pool.query<{ hash: string }>(
      'SELECT hash FROM cliente.__test_migrations WHERE name = $1',
      [GUARD_SKIP_NAME],
    );
    expect(recorded.rows[0]?.hash, 'hash do SQL aplicado registrado').toBe(hashSql(ddl));

    // Reexecução crua do mesmo DDL é insegura (relation already exists).
    await expect(applyClienteSql(pool, ddl)).rejects.toMatchObject({ code: '42P07' });

    // Guardada: hash confere, DDL pulado, nenhum erro.
    await expect(applyGuardedSql(pool, GUARD_SKIP_NAME, ddl)).resolves.toBeUndefined();

    const nameRows = await pool.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM cliente.__test_migrations WHERE name = $1',
      [GUARD_SKIP_NAME],
    );
    expect(nameRows.rows[0].n, 'um registro por nome (upsert)').toBe(1);
  });

  /**
   * Hash diferente representa uma nova versão do SQL: o guard deve reaplicar.
   * A prova é o efeito observável (DML reexecutado), não só a linha de controle.
   */
  it('whenSqlHashChanges_thenReapplies', async () => {
    const ddlV1 = [
      `CREATE TABLE IF NOT EXISTS ${GUARD_REAPPLY_TABLE} (n int);`,
      `INSERT INTO ${GUARD_REAPPLY_TABLE} (n) VALUES (1);`,
    ].join('\n');
    // Comentário muda o hash sem mudar a idempotência do DDL.
    const ddlV2 = `${ddlV1}\n-- versao 2`;

    await applyGuardedSql(pool, GUARD_REAPPLY_NAME, ddlV1);
    await applyGuardedSql(pool, GUARD_REAPPLY_NAME, ddlV1);

    const afterSame = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM ${GUARD_REAPPLY_TABLE}`,
    );
    expect(afterSame.rows[0].n, 'mesmo hash não reexecuta o DML').toBe(1);

    await applyGuardedSql(pool, GUARD_REAPPLY_NAME, ddlV2);

    const afterChange = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM ${GUARD_REAPPLY_TABLE}`,
    );
    expect(afterChange.rows[0].n, 'hash diferente reaplica o SQL').toBe(2);

    const recorded = await pool.query<{ hash: string }>(
      'SELECT hash FROM cliente.__test_migrations WHERE name = $1',
      [GUARD_REAPPLY_NAME],
    );
    expect(recorded.rows[0]?.hash, 'hash atualizado para a versão nova').toBe(hashSql(ddlV2));
  });

  it('whenMigrationContainsOwnTransaction_thenOnlyOuterControlIsStripped', () => {
    const source = [
      '-- comentario',
      'BEGIN;',
      'DO $$ BEGIN',
      '  PERFORM 1;',
      'END $$;',
      'COMMIT;',
      '',
    ].join('\n');

    const body = stripOuterTransaction(source);

    expect(
      body.match(/\bBEGIN\b/g)?.length,
      'BEGIN interno do bloco DO preservado',
    ).toBe(1);
    expect(body, 'COMMIT de topo removido').not.toMatch(/\bCOMMIT\b/);
    expect(body).toContain('PERFORM 1;');
    expect(
      body,
      'nenhum controle de transação de topo remanescente',
    ).not.toMatch(/^[ \t]*(BEGIN|COMMIT)[ \t]*;/im);
  });

  it('whenMigrationUsesCrlf_thenTransactionControlIsStripped', () => {
    const source = [
      'BEGIN;',
      'CREATE TABLE x (id int);',
      'COMMIT;',
      '',
    ].join('\r\n');

    const body = stripOuterTransaction(source);

    expect(body, 'CRLF normalizado para LF').not.toContain('\r');
    expect(body).toContain('CREATE TABLE x (id int);');
    expect(
      body,
      'nenhum BEGIN;/COMMIT; de topo remanescente (CRLF)',
    ).not.toMatch(/^[ \t]*(BEGIN|COMMIT)[ \t]*;/im);
  });

  it('whenTransactionLinesCarryTrailingComments_thenStrippedWithComment', () => {
    const source = [
      'BEGIN; -- inicio da transacao',
      'CREATE TABLE x (id int);',
      'COMMIT;  -- fim da transacao',
      '',
    ].join('\n');

    const body = stripOuterTransaction(source);

    expect(body).toContain('CREATE TABLE x (id int);');
    expect(body, 'comentário do BEGIN de topo removido').not.toContain('inicio da transacao');
    expect(body, 'comentário do COMMIT de topo removido').not.toContain('fim da transacao');
    expect(
      body,
      'nenhum BEGIN;/COMMIT; de topo remanescente (comentário)',
    ).not.toMatch(/^[ \t]*(BEGIN|COMMIT)[ \t]*;/im);
  });

  /**
   * Qualquer DDL que toque catálogo global (`pg_authid`, `pg_namespace`) precisa
   * do mesmo advisory lock da migration. O helper expõe a serialização para
   * suítes que criam objetos fora da migration (ex.: `cliente_unauth_role`).
   */
  it('whenWorkRunsUnderMigrationLock_thenLockHeldBeforeWorkAndReleasedAfter', async () => {
    const calls: string[] = [];
    const client = {
      query: async (text: string) => {
        calls.push(text);
        return { rows: [] };
      },
      release: () => {},
    };
    const fakePool = { connect: async () => client } as unknown as Pool;

    const result = await withClienteMigrationLock(fakePool, async (c) => {
      calls.push('WORK');
      await c.query('SELECT 1');
      return 'done';
    });

    const lockIndex = calls.findIndex((text) => text.startsWith('SELECT pg_advisory_lock'));
    const workIndex = calls.indexOf('WORK');
    const unlockIndex = calls.findIndex((text) => text.startsWith('SELECT pg_advisory_unlock'));
    expect(result, 'valor do work é preservado').toBe('done');
    expect(lockIndex, 'lock adquirido').toBeGreaterThanOrEqual(0);
    expect(workIndex, 'work roda depois do lock').toBeGreaterThan(lockIndex);
    expect(unlockIndex, 'unlock depois do work').toBeGreaterThan(workIndex);
  });

  it('whenWorkThrows_thenOriginalErrorPropagatesAndLockReleased', async () => {
    const originalError = Object.assign(new Error('work failed'), { code: '42710' });
    const calls: string[] = [];
    const client = {
      query: async (text: string) => {
        calls.push(text);
        return { rows: [] };
      },
      release: () => {},
    };
    const fakePool = { connect: async () => client } as unknown as Pool;

    let captured: unknown;
    try {
      await withClienteMigrationLock(fakePool, async () => {
        throw originalError;
      });
    } catch (error) {
      captured = error;
    }

    expect(captured, 'erro do work não pode ser mascarado').toBe(originalError);
    expect(
      calls.some((text) => text.startsWith('SELECT pg_advisory_unlock')),
      'lock liberado mesmo com erro',
    ).toBe(true);
  });

  /**
   * `ROLLBACK` que falha deixa a conexão em estado desconhecido: o erro deve ir
   * para `release(error)` (destrói o client), mas nunca substituir o erro
   * original do DDL.
   */
  it('whenRollbackFails_thenOriginalErrorPropagatesAndConnectionIsDestroyed', async () => {
    const originalError = Object.assign(new Error('ddl failed'), { code: '42703' });
    const rollbackError = new Error('rollback failed');

    const calls: string[] = [];
    const releases: Array<Error | undefined> = [];
    const client = {
      query: async (text: string) => {
        calls.push(text);
        if (text.startsWith('SELECT pg_advisory_lock')) return { rows: [] };
        if (text === 'BEGIN') return { rows: [] };
        if (text === 'SELECT 1') throw originalError;
        if (text === 'ROLLBACK') throw rollbackError;
        if (text.startsWith('SELECT pg_advisory_unlock')) return { rows: [] };
        throw new Error(`query inesperada: ${text}`);
      },
      release: (error?: Error) => {
        releases.push(error);
      },
    };
    const fakePool = { connect: async () => client } as unknown as Pool;

    let captured: unknown;
    try {
      await applyClienteSql(fakePool, 'SELECT 1');
    } catch (error) {
      captured = error;
    }

    expect(captured, 'erro original do DDL não pode ser mascarado').toBe(originalError);
    expect(calls, 'ROLLBACK foi tentado').toContain('ROLLBACK');
    expect(releases, 'release chamado uma única vez').toHaveLength(1);
    expect(
      releases[0],
      'ROLLBACK falho vai para release(error): client destruído, não reutilizado',
    ).toBe(rollbackError);
  });
});
