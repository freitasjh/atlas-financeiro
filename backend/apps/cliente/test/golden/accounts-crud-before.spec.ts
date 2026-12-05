import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * RF-09 — golden "antes" do CRUD de accounts. R1: o login Nest não cria sessão
 * Supabase reproduzível, então a captura sob `authenticated` +
 * `request.jwt.claim.sub` não existe. Resultado declarado: BLOQUEADO, sem
 * fixture inventada.
 */
const FIXTURE = path.resolve(__dirname, 'accounts-crud-before.fixture.json');
const STATUS = path.resolve(__dirname, 'accounts-crud-rf09.status.json');

const CASES = [
  'list.empty',
  'list.order',
  'list.owner',
  'create.seed',
  'create.default',
  'create.forbidden',
  'update.metadata',
  'update.forbidden',
  'delete.free',
  'delete.has-history',
  'delete.foreign',
];

describe('RF-09 — golden antes do CRUD de accounts (BLOQUEADO por R1)', () => {
  it('whenCaptureIsNotReproducible_thenStatusArtifactDeclaresBlockedByR1', () => {
    const status = JSON.parse(readFileSync(STATUS, 'utf8')) as {
      rf09?: { status?: string; motivo?: string };
    };
    expect(status.rf09).toEqual({ status: 'BLOQUEADO', motivo: 'R1' });
    expect(existsSync(FIXTURE), 'nenhuma baseline inventada sob R1').toBe(false);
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
    for (const caseId of CASES) {
      expect(fixture.casos, caseId).toHaveProperty(caseId);
    }
  });
});
