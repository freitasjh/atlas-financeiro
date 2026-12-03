import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { AppModule } from '../../src/app.module';
import { SESSION_STORE, createInMemorySessionStore } from '../../src/auth/session-store';
import { CLIENTE_DB, type NamedDatabase } from '../../src/database/database.tokens';
import { loadB2Env } from '../support/b2-gate';
import { applyClienteMigration } from '../support/migrate';
import { applyAccountsSchema } from '../support/accounts-schema';
import { configureEnv, createTestApp, signToken, type TestEnv } from '../support/setup';
import {
  ACCOUNTS_RPC_0046_PATH,
  ACCOUNTS_SRC_DIR,
  FROZEN_BY_HUMANS,
  assertNoDataCut,
  compareOutcomes,
  freshPlaceholderData,
  isFrozenByHumans,
  normalizeTransport,
  readAccountsFixture,
  resolvePlaceholders,
  type AccountsFixture,
  type Divergence,
  type NormalizedOutcome,
} from './accounts-golden-support';

/**
 * RF-09 — estação de rollback. Exercita a reversão aditiva: o legado (`0046`)
 * volta a servir e o golden repete 0 diff em status/corpo. Nenhum DROP/DELETE
 * de dados, nenhuma deleção de `src/`; o endpoint e a RPC coexistem.
 *
 * O adaptador de teste abaixo é uma cópia fiel de
 * `supabase/migrations/0046_accounts_default_rpc.sql:28-53`: mesma ordem
 * (desmarcar antes de promover) e mesmos rótulos (`unauthenticated`,
 * `account-not-found`). Única adaptação: dono vem por parâmetro em vez de
 * `auth.uid()` e a tabela é `cliente.accounts` (schema deste app), porque o
 * banco legado `public.accounts` não é montado nesta suíte. Nada é gravado em
 * migration ou `src/`.
 */
const LEGACY_RPC_ADAPTER_SQL = `
CREATE OR REPLACE FUNCTION cliente.legacy_set_default_account(
  p_user_id uuid,
  p_account_id uuid
)
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'unauthenticated';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM cliente.accounts a
    WHERE a.id = p_account_id
      AND a.user_id = p_user_id
  ) THEN
    RAISE EXCEPTION 'account-not-found';
  END IF;

  UPDATE cliente.accounts
  SET is_default = false
  WHERE user_id = p_user_id
    AND is_default
    AND id <> p_account_id;

  UPDATE cliente.accounts
  SET is_default = true
  WHERE id = p_account_id
    AND user_id = p_user_id;
END;
$$;
`;

const golden = readAccountsFixture() as AccountsFixture;
const data = freshPlaceholderData(golden);
const CASE_IDS = Object.keys(golden.casos).sort();

const USER_A = data.USER_A;
const A_DEFAULT = data.A_DEFAULT;
const A_SECOND = data.A_SECOND;
const FOREIGN_USER = data.FOREIGN_USER;
const FOREIGN_ACCOUNT = data.FOREIGN_ACCOUNT;

function legacyOutcomeFromError(error: unknown): NormalizedOutcome {
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes('account-not-found')) {
    return { status: 404, body: { message: 'account-not-found', error: 'Not Found', statusCode: 404 } };
  }
  if (message.includes('unauthenticated')) {
    return { status: 401, body: { message: 'Unauthorized', statusCode: 401 } };
  }
  throw error;
}

describe('rollback — legado 0046 reassume, golden 0 diff (RF-09)', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;
  let tokenA: string;

  async function defaultsOf(userId: string): Promise<string[]> {
    const result = await pool.query<{ id: string }>(
      'SELECT id FROM cliente.accounts WHERE user_id = $1 AND is_default ORDER BY id',
      [userId],
    );
    return result.rows.map((row) => row.id);
  }

  async function resetDefaults(): Promise<void> {
    await pool.query(
      'UPDATE cliente.accounts SET is_default = false WHERE user_id = ANY($1::uuid[])',
      [[USER_A, FOREIGN_USER]],
    );
    await pool.query(
      'UPDATE cliente.accounts SET is_default = true WHERE id = ANY($1::uuid[])',
      [[A_DEFAULT, FOREIGN_ACCOUNT]],
    );
  }

  /** Executa a promoção pelo caminho legado (RPC `0046` adaptada) e normaliza. */
  async function executeLegacy(userId: string | null, accountId: string): Promise<NormalizedOutcome> {
    try {
      await pool.query('SELECT cliente.legacy_set_default_account($1, $2)', [userId, accountId]);
      return { status: 204, body: {} };
    } catch (error) {
      return legacyOutcomeFromError(error);
    }
  }

  async function captureEndpoint(caseId: string): Promise<NormalizedOutcome> {
    const definition = golden.casos[caseId];
    const body = {
      accountId: resolvePlaceholders(definition.request.body.accountId, data),
    };
    let call = request(app.getHttpServer()).post(definition.request.path).send(body);
    if (definition.request.token === 'owner') {
      call = call.set('Authorization', `Bearer ${tokenA}`);
    }
    const response = await call;
    return normalizeTransport({
      host: 'http://127.0.0.1',
      path: definition.request.path,
      headers: response.headers as Record<string, string | string[] | undefined>,
      status: response.status,
      body: response.body,
    });
  }

  function legacyArgsFor(caseId: string): { userId: string | null; accountId: string } {
    const definition = golden.casos[caseId];
    return {
      userId: definition.request.token === 'owner' ? USER_A : null,
      accountId: resolvePlaceholders(definition.request.body.accountId, data),
    };
  }

  beforeAll(async () => {
    env = configureEnv();
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();

    pool = new Pool({ connectionString: b2.CLIENTE_DATABASE_URL });
    await applyClienteMigration(pool);
    await applyAccountsSchema(pool);
    // Teardown de fixture: só as linhas dos usuários efêmeros deste arquivo.
    await pool.query(
      'DELETE FROM cliente.accounts WHERE user_id = ANY($1::uuid[])',
      [[USER_A, FOREIGN_USER]],
    );
    await pool.query(
      `INSERT INTO cliente.accounts (id, user_id, is_default) VALUES
        ($1, $2, true), ($3, $2, false), ($4, $5, true)`,
      [A_DEFAULT, USER_A, A_SECOND, FOREIGN_ACCOUNT, FOREIGN_USER],
    );
    await pool.query(LEGACY_RPC_ADAPTER_SQL);

    const named = {
      token: CLIENTE_DB,
      schema: 'cliente',
      role: 'cliente_app_role',
      url: '',
      pool,
      db: drizzle(pool),
      probe: vi.fn(async () => true),
    } as unknown as NamedDatabase;

    app = await createTestApp(AppModule, CLIENTE_DB, named, [
      { token: SESSION_STORE, value: createInMemorySessionStore() },
    ]);
    tokenA = signToken(env, { sub: USER_A, role: 'admin' });
  });

  beforeEach(async () => {
    await resetDefaults();
  });

  afterAll(async () => {
    await app?.close();
    if (pool) {
      await pool.query(
        'DELETE FROM cliente.accounts WHERE user_id = ANY($1::uuid[])',
        [[USER_A, FOREIGN_USER]],
      );
      await pool.end();
    }
  });

  it('whenLegacyRpcServes_thenGoldenRepeatsZeroDiff', async () => {
    const divergences: Divergence[] = [];
    for (const id of CASE_IDS) {
      const { userId, accountId } = legacyArgsFor(id);
      const legacy = await executeLegacy(userId, accountId);
      divergences.push(...compareOutcomes(id, golden.casos[id].antes, legacy));
    }
    expect(
      divergences,
      `divergências no rollback: ${divergences.map((d) => `${d.caseId}.${d.field}`).join(', ')}`,
    ).toEqual([]);
  });

  it('whenLegacyPromotes_thenOnlyNewDefaultRemains', async () => {
    const legacy = await executeLegacy(USER_A, A_SECOND);

    expect(legacy).toEqual({ status: 204, body: {} });
    expect(await defaultsOf(USER_A)).toEqual([A_SECOND]);
    expect(await defaultsOf(FOREIGN_USER)).toEqual([FOREIGN_ACCOUNT]);
  });

  it('whenLegacyFails_thenLabelIsFixedAndNothingMutates', async () => {
    const semToken = await executeLegacy(null, A_SECOND);
    const estrangeira = await executeLegacy(USER_A, FOREIGN_ACCOUNT);

    expect(semToken.status).toBe(401);
    expect(estrangeira.status).toBe(404);
    expect(JSON.stringify(estrangeira.body)).toContain('account-not-found');
    expect(JSON.stringify(estrangeira.body)).not.toContain(FOREIGN_ACCOUNT);
    expect(await defaultsOf(USER_A)).toEqual([A_DEFAULT]);
    expect(await defaultsOf(FOREIGN_USER)).toEqual([FOREIGN_ACCOUNT]);
  });

  it('whenEndpointPromotesThenLegacyRollsBack_thenGoldenStaysZeroDiff', async () => {
    const endpoint = await captureEndpoint('sucesso');
    expect(endpoint).toEqual({ status: 204, body: {} });
    expect(await defaultsOf(USER_A)).toEqual([A_SECOND]);

    // Rollback aditivo: a RPC 0046 volta a servir e devolve a principal anterior.
    const rolledBack = await executeLegacy(USER_A, A_DEFAULT);
    expect(rolledBack).toEqual({ status: 204, body: {} });
    expect(await defaultsOf(USER_A)).toEqual([A_DEFAULT]);

    expect(compareOutcomes('sucesso', golden.casos.sucesso.antes, endpoint)).toEqual([]);
    expect(compareOutcomes('sucesso', golden.casos.sucesso.antes, rolledBack)).toEqual([]);
  });

  it('whenRollbackSqlInspected_thenNoDropDeleteOrTruncate', () => {
    expect(() => assertNoDataCut(LEGACY_RPC_ADAPTER_SQL, 'rollback-adapter')).not.toThrow();

    const rpc0046 = readFileSync(ACCOUNTS_RPC_0046_PATH, 'utf8');
    expect(rpc0046).toContain('CREATE OR REPLACE FUNCTION public.set_default_account');
    expect(rpc0046).toContain("RAISE EXCEPTION 'account-not-found'");
    expect(rpc0046).toContain("RAISE EXCEPTION 'unauthenticated'");
    expect(() => assertNoDataCut(rpc0046, '0046_accounts_default_rpc.sql')).not.toThrow();
  });

  it('whenMaliciousRollbackCutIsInspected_thenGuardFailsNamingTheCut', () => {
    expect(() => assertNoDataCut('DELETE FROM cliente.accounts', 'diff-forjado')).toThrow(
      /corte de dados proibido.*DELETE/,
    );
    expect(() => assertNoDataCut('DROP TABLE cliente.accounts', 'diff-forjado')).toThrow(
      /corte de dados proibido.*DROP/,
    );
    expect(() => assertNoDataCut('TRUNCATE cliente.accounts', 'diff-forjado')).toThrow(
      /corte de dados proibido.*TRUNCATE/,
    );
  });

  it('whenRollbackApplied_thenSourceDirectoryIsNotDeleted', () => {
    expect(existsSync(ACCOUNTS_SRC_DIR), 'src/accounts não pode ser deletado').toBe(true);
    for (const file of ['accounts.controller.ts', 'accounts.service.ts', 'accounts.module.ts']) {
      expect(existsSync(path.join(ACCOUNTS_SRC_DIR, file)), `${file} preservado`).toBe(true);
    }
  });

  it('whenFixtureFrozenByHuman_thenRf09MayBeDeclaredComplete', () => {
    expect(golden.status).toBe(FROZEN_BY_HUMANS);
    expect(isFrozenByHumans(golden), 'rollback valida a fixture congelada por humano').toBe(true);
  });
});
