import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { envSchema, validateEnv } from '../src/config/env.schema';

/**
 * NFR-01 — `CLIENTE_DATABASE_URL` continua obrigatória; C2 troca a credencial
 * embutida, nunca o nome da variável. Nenhum segredo/variável nova é exigido.
 */
const GENERIC_DB_ENV = ['DATABASE', '_URL'].join('');

const FULL_ENV = {
  CLIENTE_DATABASE_URL: 'env-injetada-pelo-teste',
  CLIENTE_JWT_SECRET: 'segredo-injetado-pelo-teste',
  CLIENTE_JWT_ISSUER: 'https://issuer.test/cliente',
  CLIENTE_JWT_AUDIENCE: 'atlas-cliente',
};

describe('NFR-01 — env nomeada e sem novo segredo', () => {
  it('whenClienteDatabaseUrlPresent_thenValidateEnvDoesNotThrow', () => {
    expect(validateEnv(FULL_ENV)).toEqual(FULL_ENV);
  });

  it('whenClienteDatabaseUrlMissing_thenValidateEnvThrows', () => {
    const { CLIENTE_DATABASE_URL: _omitted, ...withoutDb } = FULL_ENV;
    expect(() => validateEnv(withoutDb)).toThrow();
  });

  it('whenGenericDatabaseUrlKeyPresent_thenValidateEnvThrows', () => {
    expect(() => validateEnv({ ...FULL_ENV, [GENERIC_DB_ENV]: 'x' })).toThrow(
      /URL genérica de banco proibida/,
    );
  });

  it('whenSchemaInspected_thenOnlyTheFourFrozenNamesAreRequired', () => {
    const source = readFileSync(
      path.resolve(process.cwd(), 'apps/cliente/src/config/env.schema.ts'),
      'utf8',
    );
    expect(source).toContain('CLIENTE_DATABASE_URL');
    expect(Object.keys(envSchema.shape).sort()).toEqual([
      'CLIENTE_DATABASE_URL',
      'CLIENTE_JWT_AUDIENCE',
      'CLIENTE_JWT_ISSUER',
      'CLIENTE_JWT_SECRET',
    ]);
  });
});
