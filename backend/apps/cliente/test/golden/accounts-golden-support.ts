import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import path from 'node:path';

/**
 * RF-05 / RF-09 — suporte comum das 3 estações do golden `accounts`:
 * "antes" (outcome do SDK legado), "depois" (endpoint) e rollback (RPC `0046`).
 *
 * Normalização decidida (DECISAO-RF-02 §0): **host/path + status/corpo**.
 * Host e path deixam de ser eixos de divergência; status e corpo são
 * comparados e congelados; headers NÃO fazem parte do conjunto decidido.
 */

export const ACCOUNTS_FIXTURE_PATH = path.resolve(
  process.cwd(),
  'apps/cliente/test/golden/accounts-before.fixture.json',
);

export const ACCOUNTS_RPC_0046_PATH = path.resolve(
  process.cwd(),
  '..',
  'supabase/migrations/0046_accounts_default_rpc.sql',
);

export const ACCOUNTS_SRC_DIR = path.resolve(
  process.cwd(),
  'apps/cliente/src/accounts',
);

/**
 * Allow-list fechada: só estes papéis humanos congelam a fixture.
 * `humano` registra a aprovação humana explícita de 2026-12-03; os papéis
 * nominais seguem aceitos e nenhum outro valor é admitido.
 */
export const APPROVERS = ['product-manager', 'qa-engineer', 'humano'] as const;
export type Approver = (typeof APPROVERS)[number];

export const PENDING_HUMAN_APPROVAL = 'pending_human_approval';
export const FROZEN_BY_HUMANS = 'frozen';

export type LegacyOutcome = 'void' | 'unauthenticated' | 'account-not-found';

/** Envelope normalizado: só o que a decisão manda comparar. */
export interface NormalizedOutcome {
  status: number;
  body: unknown;
}

/** O que chega do transporte — host/path/headers existem, mas são descartados. */
export interface TransportResponse {
  host?: string;
  path?: string;
  headers?: Record<string, string | string[] | undefined>;
  status: number;
  body: unknown;
}

export interface LegacyCall {
  rpc: string;
  outcome: LegacyOutcome;
  host: string;
  path: string;
}

export interface AccountsCase {
  request: {
    method: string;
    path: string;
    token: 'owner' | null;
    body: { accountId: string };
  };
  legacy: LegacyCall;
  antes: NormalizedOutcome;
}

export interface Approval {
  aprovado_por: string | null;
  data: string | null;
  artefato: string | null;
  pendencia?: string;
}

export interface AccountsFixture {
  fixtureVersion: string;
  status: string;
  escopo: string;
  normalizacao: {
    comparados: string[];
    normalizados: string[];
    excluidos: Record<string, string>;
  };
  aprovacao: Approval;
  placeholders: Record<string, string>;
  casos: Record<string, AccountsCase>;
}

export interface Divergence {
  caseId: string;
  field: string;
  before: unknown;
  after: unknown;
}

/**
 * Mapeamento determinístico do outcome do SDK legado para o status/corpo
 * decididos (TASKS RF-05:497). `void` = RPC `RETURNS void` (0046:22) ⇒ 204 sem
 * corpo; `unauthenticated` ⇒ 401; `account-not-found` ⇒ 404 com rótulo fixo,
 * sem id/PII (0046:31,39).
 */
export const LEGACY_HTTP_MAP: Record<LegacyOutcome, NormalizedOutcome> = {
  void: { status: 204, body: {} },
  unauthenticated: {
    status: 401,
    body: { message: 'Unauthorized', statusCode: 401 },
  },
  'account-not-found': {
    status: 404,
    body: { message: 'account-not-found', error: 'Not Found', statusCode: 404 },
  },
};

export function legacyOutcomeToSnapshot(outcome: LegacyOutcome): NormalizedOutcome {
  return LEGACY_HTTP_MAP[outcome];
}

/** Normalização decidida: descarta host, path e headers por construção. */
export function normalizeTransport(response: TransportResponse): NormalizedOutcome {
  return { status: response.status, body: response.body };
}

/**
 * Compara status e corpo e devolve divergência nomeada `caseId.field`.
 * 0 divergências = verde.
 */
export function compareOutcomes(
  caseId: string,
  before: NormalizedOutcome,
  after: NormalizedOutcome,
): Divergence[] {
  const found: Divergence[] = [];
  if (before.status !== after.status) {
    found.push({ caseId, field: 'status', before: before.status, after: after.status });
  }
  if (!isDeepStrictEqual(before.body, after.body)) {
    found.push({ caseId, field: 'body', before: before.body, after: after.body });
  }
  return found;
}

export function readAccountsFixture(): AccountsFixture | null {
  try {
    return JSON.parse(readFileSync(ACCOUNTS_FIXTURE_PATH, 'utf8')) as AccountsFixture;
  } catch {
    return null;
  }
}

/**
 * Guarda de aprovação humana. Enquanto `status` não for `frozen`, a fixture
 * permanece pendente — nenhuma suíte pode declarar RF-05/RF-09 concluído.
 * Congelar exige: status `frozen`, aprovador na allow-list, data válida e
 * artefato de assinatura não vazio.
 */
export function isFrozenByHumans(source: AccountsFixture | null): boolean {
  if (!source) return false;
  if (source.status !== FROZEN_BY_HUMANS) return false;
  const approval = source.aprovacao;
  if (!approval) return false;
  if (!APPROVERS.includes(approval.aprovado_por as Approver)) return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(approval.data ?? '')) return false;
  if (typeof approval.artefato !== 'string' || approval.artefato.trim() === '') return false;
  return true;
}

/** Substitui placeholders `<KEY>` do fixture pelos UUIDs efêmeros do teste. */
export function resolvePlaceholders(
  value: string,
  data: Readonly<Record<string, string>>,
): string {
  return value.replace(/<([A-Z0-9_]+)>/g, (_match, key: string) => {
    const resolved = data[key];
    if (!resolved) throw new Error(`placeholder <${key}> ausente no fixture`);
    return resolved;
  });
}

/** UUIDs efêmeros: nenhum valor real de tenant é gravado no fixture. */
export function freshPlaceholderData(
  source: AccountsFixture,
): Record<string, string> {
  const data: Record<string, string> = {};
  for (const key of Object.keys(source.placeholders)) {
    // UUID efêmero: forma válida, nenhum valor real de tenant.
    data[key] = randomUUID();
  }
  return data;
}

const DATA_CUT_PATTERN = /\b(DROP|DELETE|TRUNCATE)\b/i;

/**
 * Guarda RF-09: corte de dados (DROP/DELETE/TRUNCATE) no SQL do rollback falha.
 * Lança com o trecho ofensivo; não executa nada.
 */
export function assertNoDataCut(sql: string, origem: string): void {
  const match = DATA_CUT_PATTERN.exec(sql);
  if (match) {
    throw new Error(`corte de dados proibido em ${origem}: "${match[0]}"`);
  }
}
