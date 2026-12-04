import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * RF-10 — golden "antes" da escrita. R1: o login Nest não cria sessão Supabase
 * reproduzível, então a captura sob `authenticated` + `request.jwt.claim.sub`
 * não existe. Resultado declarado: BLOQUEADO, sem fixture inventada.
 */
const FIXTURE = path.resolve(__dirname, 'transactions-write-before.fixture.json');
const STATUS = path.resolve(__dirname, 'transactions-write-rf10.status.json');

describe('RF-10 — golden antes da escrita (BLOQUEADO por R1)', () => {
  it('whenCaptureIsNotReproducible_thenStatusArtifactDeclaresBlockedByR1', () => {
    const status = JSON.parse(readFileSync(STATUS, 'utf8')) as {
      rf10?: { status?: string; motivo?: string };
    };
    expect(status.rf10).toEqual({ status: 'BLOQUEADO', motivo: 'R1' });
    expect(existsSync(FIXTURE), 'nenhuma baseline sob R1').toBe(false);
  });

  it('whenFixtureExists_thenItMustBeFrozenByHumanInAuthenticatedContext', () => {
    if (!existsSync(FIXTURE)) return;

    const fixture = JSON.parse(readFileSync(FIXTURE, 'utf8')) as {
      status?: string;
      contexto?: string;
      aprovacao?: { aprovado_por?: string; data?: string };
      normalizacao?: unknown;
      casos?: Record<string, unknown>;
    };
    expect(fixture.status).toBe('frozen');
    expect(fixture.contexto).toContain('authenticated');
    expect(fixture.contexto).toContain('request.jwt.claim.sub');
    expect(fixture.aprovacao?.aprovado_por).toBe('humano');
    expect(fixture.aprovacao?.data).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(fixture.normalizacao).toBeTruthy();
    for (const caseId of [
      'create.row',
      'create.negative',
      'update.move',
      'delete.row',
      'delete.absent',
      'reconciled.flag',
      'deny.cross-owner',
    ]) {
      expect(fixture.casos, caseId).toHaveProperty(caseId);
    }
  });
});
