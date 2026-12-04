import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * RF-10 — lado "depois" (Nest) da comparação do golden. Sem fixture `frozen`
 * (R1), não há comparação nem PASS inventado: o artefato de status declara
 * BLOQUEADO. Quando a fixture existir, a normalização deve excluir
 * host/path/schema e `created_at`, comparando `status` + corpo normalizado.
 */
const FIXTURE = path.resolve(__dirname, 'transactions-write-before.fixture.json');
const STATUS = path.resolve(__dirname, 'transactions-write-rf10.status.json');

describe('RF-10 — comparação depois do golden da escrita', () => {
  it('whenFixtureIsAbsent_thenBlockedStatusIsTheOnlyClaim', () => {
    const status = JSON.parse(readFileSync(STATUS, 'utf8')) as {
      rf10?: { status?: string; motivo?: string };
    };
    expect(existsSync(FIXTURE)).toBe(false);
    expect(status.rf10).toEqual({ status: 'BLOQUEADO', motivo: 'R1' });
  });

  it('whenFixtureExists_thenNormalizationExcludesTransportAndCreatedAt', () => {
    if (!existsSync(FIXTURE)) return;

    const fixture = JSON.parse(readFileSync(FIXTURE, 'utf8')) as {
      status?: string;
      normalizacao?: { excluir?: string[] };
    };
    expect(fixture.status).toBe('frozen');
    const excluded = (fixture.normalizacao?.excluir ?? []).join(' ');
    for (const field of ['host', 'path', 'created_at']) {
      expect(excluded, field).toContain(field);
    }
  });
});
