import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * RF-06 — golden sombra. R1: o login Nest não cria sessão Supabase e esta fatia
 * não fixa DSN/role de harness, então o "antes" sob `authenticated` + claim não
 * é reproduzível aqui. Resultado declarado em artefato de status: BLOQUEADO,
 * sem fixture inventada. Se alguém capturar depois, a fixture precisa estar
 * `frozen`, aprovada por humano e declarar o contexto `authenticated`.
 */
const FIXTURE = path.resolve(__dirname, 'transactions-before.fixture.json');
const STATUS = path.resolve(__dirname, 'transactions-rf06.status.json');

describe('RF-06 — golden sombra (BLOQUEADO por R1, sem baseline inventada)', () => {
  it('whenCaptureIsNotReproducible_thenStatusArtifactDeclaresBlockedByR1', () => {
    const status = JSON.parse(readFileSync(STATUS, 'utf8')) as {
      rf06?: { status?: string; motivo?: string };
    };
    expect(status.rf06).toEqual({ status: 'BLOQUEADO', motivo: 'R1' });
    expect(existsSync(FIXTURE), 'nenhuma baseline sob R1').toBe(false);
  });

  it('whenFixtureExists_thenItMustBeFrozenByHumanInAuthenticatedContext', () => {
    if (!existsSync(FIXTURE)) return;

    const fixture = JSON.parse(readFileSync(FIXTURE, 'utf8')) as {
      status?: string;
      contexto?: string;
      aprovacao?: { aprovado_por?: string; data?: string };
      normalizacao?: unknown;
    };
    expect(fixture.status).toBe('frozen');
    expect(fixture.contexto).toContain('authenticated');
    expect(fixture.contexto).toContain('request.jwt.claim.sub');
    expect(fixture.aprovacao?.aprovado_por).toBe('humano');
    expect(fixture.aprovacao?.data).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(fixture.normalizacao).toBeTruthy();
  });
});
