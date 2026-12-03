import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { CLIENTE_DB } from '../src/database/database.tokens';

/**
 * RF-10 / must-fix — `AccountsModule` não pode degradar para `db ?? {}`.
 * Um `NamedDatabase` sem `db` tem de falhar no boot (DI/DrizzleModule), nunca
 * subir com um cliente vazio e falhar só no primeiro request.
 */
describe('AccountsModule — conexão nomeada sem fallback', () => {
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
});
