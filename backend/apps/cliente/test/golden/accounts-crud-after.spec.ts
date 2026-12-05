import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * RF-09 — golden "depois" do CRUD de accounts. Sem a fixture "antes" congelada
 * (R1 impede `authenticated` + claim reproduzível), não há paridade a comparar:
 * o estado é BLOQUEADO, sem PASS inventado.
 */
const FIXTURE = path.resolve(__dirname, 'accounts-crud-before.fixture.json');
const STATUS = path.resolve(__dirname, 'accounts-crud-rf09.status.json');

describe('RF-09 — golden depois do CRUD de accounts (BLOQUEADO por R1)', () => {
  it('whenBeforeFixtureIsAbsent_thenStatusArtifactDeclaresBlockedByR1', () => {
    const status = JSON.parse(readFileSync(STATUS, 'utf8')) as {
      rf09?: { status?: string; motivo?: string };
    };
    expect(status.rf09).toEqual({ status: 'BLOQUEADO', motivo: 'R1' });
    expect(existsSync(FIXTURE), 'nenhuma baseline inventada sob R1').toBe(false);
  });
});
