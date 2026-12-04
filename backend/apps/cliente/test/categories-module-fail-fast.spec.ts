import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { CLIENTE_DB } from '../src/database/database.tokens';
import { CategoriesModule } from '../src/categories/categories.module';
import { configureEnv } from './support/setup';

/**
 * NFR-02 — `CategoriesModule` usa a conexão nomeada `CLIENTE_DB` sem fallback.
 * Um `NamedDatabase` sem `db` falha no boot (DI/DrizzleModule), nunca sobe com
 * um cliente vazio para falhar só no primeiro request.
 */
describe('CategoriesModule — conexão nomeada sem fallback', () => {
  it('whenNamedDatabaseHasNoDb_thenBootFails', async () => {
    configureEnv();
    const incomplete = {
      token: CLIENTE_DB,
      schema: 'cliente',
      role: 'cliente_app_role',
      probe: async () => true,
    };

    await expect(
      Test.createTestingModule({ imports: [CategoriesModule] })
        .overrideProvider(CLIENTE_DB)
        .useValue(incomplete)
        .compile(),
    ).rejects.toThrow();
  });
});
