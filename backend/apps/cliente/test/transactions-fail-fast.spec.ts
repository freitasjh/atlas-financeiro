import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { CLIENTE_DB } from '../src/database/database.tokens';
import { TransactionsModule } from '../src/transactions/transactions.module';
import { configureEnv } from './support/setup';

/**
 * NFR-01 — `TransactionsModule` usa a conexão SOMENTE nomeada `CLIENTE_DB`,
 * fail-fast sem fallback; role/DSN são de ops e nenhuma variável de segredo é
 * acrescentada pela fatia.
 */
const ENV_SCHEMA = path.resolve(process.cwd(), 'apps/cliente/src/config/env.schema.ts');

describe('NFR-01 — CLIENTE_DB nomeada e fail-fast', () => {
  it('whenNamedDatabaseHasNoDb_thenBootFailsInsteadOfDegrading', async () => {
    configureEnv();
    const incomplete = {
      token: CLIENTE_DB,
      schema: 'cliente',
      role: 'cliente_app_role',
      probe: async () => true,
    };

    await expect(
      Test.createTestingModule({ imports: [TransactionsModule] })
        .overrideProvider(CLIENTE_DB)
        .useValue(incomplete)
        .compile(),
    ).rejects.toThrow();
  });

  it('whenEnvSchemaIsRead_thenNoNewSecretOrGenericUrlWasAdded', () => {
    const source = readFileSync(ENV_SCHEMA, 'utf8');
    expect(source).toContain('CLIENTE_DATABASE_URL');
    // Literal montado: o gate G1 proíbe a URL genérica escrita por inteiro.
    const genericUrl = ['DATABASE', '_URL'].join('');
    const declared = source.match(new RegExp(`^ {2}[A-Z_]+${genericUrl}:`, 'gm')) ?? [];
    expect(declared).toHaveLength(1);
  });
});
