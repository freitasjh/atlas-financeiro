import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * RF-05 — lado "depois" (Nest) da comparação do golden. Sem fixture `frozen`
 * (R1), não há comparação nem PASS inventado: o artefato de status declara
 * BLOQUEADO. Quando a fixture existir, a normalização deve excluir
 * host/path/schema e `created_at`, comparando `status` + corpo normalizado com
 * divergências nomeadas `caseId.field`. (prova local, não produção; E2 aberto)
 */
const FIXTURE = path.resolve(__dirname, 'transfer-before.fixture.json');
const STATUS = path.resolve(__dirname, 'transfer-rf05.status.json');

describe('RF-05 — comparação depois do golden de transferência', () => {
  it('whenFixtureIsAbsent_thenBlockedStatusIsTheOnlyClaim', () => {
    const status = JSON.parse(readFileSync(STATUS, 'utf8')) as {
      rf05?: { status?: string; motivo?: string };
    };
    expect(existsSync(FIXTURE)).toBe(false);
    expect(status.rf05).toEqual({ status: 'BLOQUEADO', motivo: 'R1' });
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
