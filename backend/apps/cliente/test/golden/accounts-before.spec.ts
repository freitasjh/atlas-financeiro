import { describe, expect, it } from 'vitest';
import {
  ACCOUNTS_FIXTURE_PATH,
  APPROVERS,
  FROZEN_BY_HUMANS,
  PENDING_HUMAN_APPROVAL,
  compareOutcomes,
  freshPlaceholderData,
  isFrozenByHumans,
  legacyOutcomeToSnapshot,
  normalizeTransport,
  readAccountsFixture,
  resolvePlaceholders,
  type AccountsFixture,
} from './accounts-golden-support';

/**
 * RF-05 — estação "antes". Congela o outcome do SDK legado (`set_default_account`)
 * normalizado para status/corpo decididos. NÃO chama o endpoint e NÃO toca banco:
 * é a fixture congelada (`frozen`) e aprovada por humano em 2026-12-03.
 *
 * Escopo: somente a promoção `set_default_account`; `createAccount` inteiro fica fora.
 * Normalização: host/path + status/corpo; headers fora do conjunto.
 */
const fixture = readAccountsFixture();
const golden = fixture as AccountsFixture;
const CASE_IDS = Object.keys(golden?.casos ?? {}).sort();

describe('golden "antes" — accounts (RF-05)', () => {
  it('whenFixtureLoaded_thenFrozenAndApprovedByHumans', () => {
    expect(fixture, `fixture ausente em ${ACCOUNTS_FIXTURE_PATH}`).not.toBeNull();
    expect(golden.status).toBe(FROZEN_BY_HUMANS);
    expect(golden.aprovacao.aprovado_por).toBe('humano');
    expect(golden.aprovacao.data).toBe('2026-12-03');
    expect(golden.aprovacao.artefato).toBe(
      'backend/apps/cliente/test/golden/accounts-before.fixture.json',
    );
    expect(isFrozenByHumans(golden), 'fixture aprovada por humano precisa congelar').toBe(true);
  });

  it('whenFixtureInspected_thenCoversSuccess401And404Only', () => {
    expect(CASE_IDS).toEqual(['conta estrangeira', 'sem token', 'sucesso'].sort());

    const outcomes = CASE_IDS.map((id) => golden.casos[id].legacy.outcome).sort();
    expect(outcomes).toEqual(['account-not-found', 'unauthenticated', 'void'].sort());

    const statuses = CASE_IDS.map((id) => golden.casos[id].antes.status).sort();
    expect(statuses).toEqual([204, 401, 404]);

    expect(golden.normalizacao.comparados).toEqual(['status', 'body']);
    expect(golden.normalizacao.normalizados).toEqual(['host', 'path']);
    expect(golden.normalizacao.excluidos.headers).toContain('fora do conjunto');
    expect(golden.normalizacao.excluidos.createAccount).toContain('fora do escopo');
  });

  it('whenLegacyOutcomeMapped_thenAntesMatchesDecidedStatusBody', () => {
    for (const id of CASE_IDS) {
      const mapped = legacyOutcomeToSnapshot(golden.casos[id].legacy.outcome);
      const divergences = compareOutcomes(id, mapped, golden.casos[id].antes);
      expect(divergences, `${id}: antes divergiu do mapeamento legado`).toEqual([]);
    }
  });

  it('whenSuccessCase_then204HasNoBody', () => {
    const sucesso = golden.casos.sucesso.antes;
    expect(sucesso.status).toBe(204);
    expect(sucesso.body).toEqual({});
  });

  it('whenFailureCases_thenLabelsCarryNoPii', () => {
    const data = freshPlaceholderData(golden);
    // Detector de UUID real (prefixo de 8-4-4). Precisa ter dentes: se o padrão
    // estivesse quebrado, a checagem abaixo passaria vaziamente.
    const UUID_PATTERN = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-/i;

    const resolvedRequest = resolvePlaceholders(
      golden.casos.sucesso.request.body.accountId,
      data,
    );
    expect(resolvedRequest, 'detector precisa reconhecer UUID resolvido').toMatch(UUID_PATTERN);
    expect(JSON.stringify({ accountId: resolvedRequest })).toMatch(UUID_PATTERN);

    for (const id of CASE_IDS) {
      const serialized = JSON.stringify(golden.casos[id].antes.body);
      expect(serialized, `${id}: corpo vazou UUID (padrão)`).not.toMatch(UUID_PATTERN);
      for (const value of Object.values(data)) {
        expect(serialized, `${id}: corpo vazou UUID de fixture`).not.toContain(value);
      }
      for (const key of Object.keys(golden.placeholders)) {
        expect(serialized, `${id}: corpo vazou placeholder cru <${key}>`).not.toContain(
          `<${key}>`,
        );
      }
    }

    // Rótulos exatos preservados (sem id/PII).
    expect(JSON.stringify(golden.casos['sem token'].antes.body)).toContain('Unauthorized');
    expect(JSON.stringify(golden.casos['conta estrangeira'].antes.body)).toContain('account-not-found');
  });

  it('whenOnlyHostAndPathDiffer_thenNoDivergence', () => {
    const endpoint = normalizeTransport({
      host: 'http://127.0.0.1:3001',
      path: '/accounts/set-default',
      headers: { 'x-trace': 'endpoint' },
      status: 204,
      body: {},
    });
    const legacy = normalizeTransport({
      host: 'https://projeto-supabase.test',
      path: '/rest/v1/rpc/set_default_account',
      headers: { 'content-range': '0' },
      status: 204,
      body: {},
    });

    expect(compareOutcomes('sucesso', legacy, endpoint)).toEqual([]);
    expect(Object.keys(endpoint).sort()).toEqual(['body', 'status']);
  });

  it('whenStatusDiverges_thenReportsCaseIdStatus', () => {
    const found = compareOutcomes(
      'conta estrangeira',
      golden.casos['conta estrangeira'].antes,
      { status: 200, body: golden.casos['conta estrangeira'].antes.body },
    );
    expect(found.map((item) => `${item.caseId}.${item.field}`)).toEqual([
      'conta estrangeira.status',
    ]);
  });

  it('whenBodyDiverges_thenReportsCaseIdBody', () => {
    const found = compareOutcomes('sucesso', golden.casos.sucesso.antes, {
      status: 204,
      body: { extra: true },
    });
    expect(found.map((item) => `${item.caseId}.${item.field}`)).toEqual(['sucesso.body']);
  });

  it('whenRequestPlaceholdersResolved_thenEveryValueIsUuid', () => {
    const data = freshPlaceholderData(golden);
    for (const id of CASE_IDS) {
      const resolved = resolvePlaceholders(golden.casos[id].request.body.accountId, data);
      expect(resolved).toMatch(/^[0-9a-f-]{36}$/);
    }
    const missing = () => resolvePlaceholders('<NAO_DECLARADO>', data);
    expect(missing).toThrow(/placeholder <NAO_DECLARADO> ausente/);
  });

  describe('guarda de aprovação humana', () => {
    function frozenInMemory(aprovadoPor: string): AccountsFixture {
      return {
        ...structuredClone(golden),
        status: FROZEN_BY_HUMANS,
        aprovacao: {
          aprovado_por: aprovadoPor,
          data: '2026-12-03',
          artefato: '.doc/aprovacoes/accounts-golden-2026-12-03.md',
        },
      };
    }

    it('whenForgedApproverPlanted_thenGuardStaysLocked', () => {
      expect(isFrozenByHumans(frozenInMemory('backend-engineer'))).toBe(false);
      expect(isFrozenByHumans(frozenInMemory('eu'))).toBe(false);
      expect(isFrozenByHumans(frozenInMemory(PENDING_HUMAN_APPROVAL))).toBe(false);
    });

    it('whenAllowListedApproverWithArtifactPlantedInMemory_thenGuardUnlocksButDiskStaysPending', () => {
      expect(isFrozenByHumans(frozenInMemory(APPROVERS[0]))).toBe(true);
      const semArtefato = frozenInMemory(APPROVERS[1]);
      semArtefato.aprovacao.artefato = '';
      expect(isFrozenByHumans(semArtefato)).toBe(false);
    });

    it('whenFixtureFrozenByHuman_thenRf05MayBeDeclaredComplete', () => {
      expect(golden.status).toBe(FROZEN_BY_HUMANS);
      expect(isFrozenByHumans(golden)).toBe(true);
    });

    it('whenFixtureNotFrozenOrWithoutApproval_thenGuardStaysLocked', () => {
      const pending = structuredClone(golden);
      pending.status = PENDING_HUMAN_APPROVAL;
      expect(isFrozenByHumans(pending), 'status pendente não congela').toBe(false);

      const semAprovador = structuredClone(golden);
      semAprovador.aprovacao.aprovado_por = null;
      expect(isFrozenByHumans(semAprovador), 'sem aprovador não congela').toBe(false);

      const semArtefato = structuredClone(golden);
      semArtefato.aprovacao.artefato = '';
      expect(isFrozenByHumans(semArtefato), 'sem artefato não congela').toBe(false);
    });
  });
});
