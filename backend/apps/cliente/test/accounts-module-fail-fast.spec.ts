import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { CLIENTE_DB } from '../src/database/database.tokens';

/**
 * RF-10 / must-fix — `AccountsModule` não pode degradar para `db ?? {}`.
 * Um `NamedDatabase` sem `db` tem de falhar no boot (DI/DrizzleModule), nunca
 * subir com um cliente vazio e falhar só no primeiro request.
 */
describe('NFR-01 — AccountsModule com conexão nomeada sem fallback', () => {
  it('whenNamedDatabaseHasNoDb_thenBootFails', async () => {
    const incomplete = {
      token: CLIENTE_DB,
      schema: 'cliente',
      role: 'cliente_app_role',
      probe: async () => true,
    };

    await expect(
      Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(CLIENTE_DB)
        .useValue(incomplete)
        .compile(),
    ).rejects.toThrow();
  });

  it('whenAccountsModuleIsRead_thenItUsesOnlyTheNamedClienteDbAndNoNewEnv', () => {
    const moduleSource = readFileSync(
      path.resolve(__dirname, '../src/accounts/accounts.module.ts'),
      'utf8',
    );
    expect(moduleSource).toContain('CLIENTE_DB');
    expect(moduleSource).not.toMatch(/process\.env/);

    const envSchema = readFileSync(
      path.resolve(__dirname, '../src/config/env.schema.ts'),
      'utf8',
    );
    expect(envSchema).toContain('CLIENTE_DATABASE_URL');
    expect(envSchema).not.toMatch(/ACCOUNTS?_/);
  });
});
