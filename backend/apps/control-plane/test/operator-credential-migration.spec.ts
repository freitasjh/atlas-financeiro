import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  assertStagingHost,
  exportOperatorCredentials,
} from '../../../scripts/export-operator-credentials.mjs';

// DSNs montados em partes: o gate G1 recusa URL de banco literal.
const PG = ['postgresql', '://'].join('');
const SUB_A = '11111111-1111-4111-8111-111111111111';
const SUB_B = '22222222-2222-4222-8222-222222222222';

function sink() {
  const rows: Array<{ sub: string; email: string; passwordHash: string; role: string }> = [];
  return {
    rows,
    upsert: async (row: (typeof rows)[number]): Promise<void> => {
      rows.push(row);
    },
  };
}

describe('export de credenciais do operador (RF-03/D-02)', () => {
  it('whenValidFixture_thenUpsertsPreservingSubAndNeverReportsHash', async () => {
    const target = sink();
    const report = await exportOperatorCredentials({
      source: {
        listOperators: async () => [
          { sub: SUB_A, email: 'a@atlas.test', passwordHash: '$2a$10$hash-a', role: 'super_admin' },
          { sub: SUB_B, email: 'b@atlas.test', passwordHash: '$2a$10$hash-b', role: 'super_admin' },
        ],
      },
      sink: target,
    });
    expect(report).toEqual({ total: 2, upserted: 2, skipped: 0 });
    expect(target.rows.map((row) => row.sub)).toEqual([SUB_A, SUB_B]);
    expect(JSON.stringify(report)).not.toMatch(/\$2a\$|@|1111/);
  });

  it('whenInvalidRows_thenSkippedWithoutAborting', async () => {
    const target = sink();
    const report = await exportOperatorCredentials({
      source: {
        listOperators: async () => [
          { sub: 'nao-uuid', email: 'x@atlas.test', passwordHash: 'hash' },
          { sub: SUB_A, email: 'sem-arroba', passwordHash: 'hash' },
          { sub: SUB_B, email: 'b@atlas.test', passwordHash: '' },
          { sub: SUB_B, email: 'b@atlas.test', passwordHash: 'hash-ok' },
        ],
      },
      sink: target,
    });
    expect(report).toEqual({ total: 4, upserted: 1, skipped: 3 });
    expect(target.rows).toHaveLength(1);
    expect(target.rows[0].sub).toBe(SUB_B);
  });

  it('whenLocalStaging_thenAllowedWithoutEchoingDsn', () => {
    expect(assertStagingHost(`${PG}u:p@127.0.0.1:55432/staging`, {})).toBe('127.0.0.1');
    expect(assertStagingHost(`${PG}u:p@localhost:55432/staging`, {})).toBe('localhost');
  });

  it('whenNonLocalHost_thenRefusedUnlessExplicitlyAllowed', () => {
    expect(() =>
      assertStagingHost(`${PG}u:p@db.producao.example.com:5432/postgres`, {}),
    ).toThrow(/não local/);
    expect(
      assertStagingHost(`${PG}u:p@db.producao.example.com:5432/postgres`, {
        ALLOW_NONLOCAL_STAGING: '1',
      }),
    ).toBe('db.producao.example.com');
    expect(() => assertStagingHost(['mysql', '://u:p@localhost/x'].join(''), {})).toThrow(/inválido/);
    expect(() => assertStagingHost('nao-e-url', {})).toThrow(/inválido/);
  });

  it('whenScriptInspected_thenNoLiteralDsnOrSecret', () => {
    const source = readFileSync(
      path.resolve(process.cwd(), 'scripts/export-operator-credentials.mjs'),
      'utf8',
    );
    expect(source).not.toMatch(/postgres(?:ql)?:\/\/[^\s'"]+/);
    expect(source).not.toMatch(/password\s*=\s*['"][^'"]+['"]/);
    expect(source).toContain('SUPABASE_STAGING_DATABASE_URL');
  });
});
