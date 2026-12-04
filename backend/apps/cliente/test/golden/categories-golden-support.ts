import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import path from 'node:path';
import type { Pool } from 'pg';

/**
 * RF-06 — suporte das três estações do golden `categories`. Normalização
 * decidida (ADR-001 §6): comparar `status` + `body`; host/path/headers ficam
 * FORA. O "antes" só vale sob `SET LOCAL ROLE authenticated` + claim; a
 * conexão `postgres` (BYPASSRLS) aborta a captura.
 */
export const CATEGORIES_FIXTURE_PATH = path.resolve(
  process.cwd(),
  'apps/cliente/test/golden/categories-before.fixture.json',
);

export const CATEGORIES_SRC_DIR = path.resolve(
  process.cwd(),
  'apps/cliente/src/categories',
);

/** RF-06 — só aprovação HUMANA congela a fixture; papéis de processo não. */
export const APPROVERS = ['humano'] as const;
export type Approver = (typeof APPROVERS)[number];

export const FROZEN_BY_HUMANS = 'frozen';
export const DRAFT = 'draft';

export interface NormalizedOutcome {
  status: number;
  body: unknown;
}

export interface TransportResponse {
  host?: string;
  path?: string;
  headers?: Record<string, string | string[] | undefined>;
  status: number;
  body: unknown;
}

export interface CategoriesCase {
  request: {
    method: string;
    path: string;
    token: 'owner' | null;
    body?: unknown;
    nota?: string;
  };
  antes: NormalizedOutcome;
}

export interface CategoriesFixture {
  fixtureVersion: string;
  status: string;
  escopo: string;
  contexto: string;
  normalizacao: {
    comparados: string[];
    normalizados: string[];
    excluidos: Record<string, string>;
  };
  aprovacao: {
    aprovado_por: string | null;
    data: string | null;
    artefato: string | null;
    pendencia?: string;
  };
  placeholders: Record<string, string>;
  casos: Record<string, CategoriesCase>;
  nao_capturados?: Record<string, string>;
}

export interface Divergence {
  caseId: string;
  field: string;
  before: unknown;
  after: unknown;
}

/** Aborta se a captura não rodou na superfície que faz a regra morder. */
export function assertCaptureContext(currentUser: string, bypassRls: boolean): void {
  if (currentUser !== 'authenticated') {
    throw new Error(
      `baseline deve rodar sob SET LOCAL ROLE authenticated (current_user=${currentUser})`,
    );
  }
  if (bypassRls !== false) {
    throw new Error('baseline BYPASSRLS proibida: capture sob role authenticated + claim');
  }
}

export function normalizeTransport(response: TransportResponse): NormalizedOutcome {
  return { status: response.status, body: response.body };
}

/** Placeholder congelado do id gerado no caso "criar válido" (fixture `frozen`). */
export const CREATED_ID_PLACEHOLDER = '<CREATED_ID>';

/**
 * Normaliza o id gerado no INSERT para o placeholder congelado. Só reescreve
 * `body.data.id`; status e os demais campos continuam comparados literalmente.
 * Aplicado EXCLUSIVAMENTE ao caso cujo "antes" usa `<CREATED_ID>`.
 */
export function normalizeCreatedId(outcome: NormalizedOutcome): NormalizedOutcome {
  const body = outcome.body;
  if (body === null || typeof body !== 'object' || !('data' in body)) return outcome;
  const data = (body as { data?: unknown }).data;
  if (data === null || typeof data !== 'object' || !('id' in data)) return outcome;
  return {
    status: outcome.status,
    body: {
      ...(body as Record<string, unknown>),
      data: { ...(data as Record<string, unknown>), id: CREATED_ID_PLACEHOLDER },
    },
  };
}

/** Verdadeiro só para o caso congelado com `data.id === '<CREATED_ID>'`. */
export function expectsCreatedIdPlaceholder(definition: CategoriesCase): boolean {
  const body = definition.antes.body;
  if (body === null || typeof body !== 'object' || !('data' in body)) return false;
  const data = (body as { data?: unknown }).data;
  return (
    data !== null &&
    typeof data === 'object' &&
    (data as Record<string, unknown>).id === CREATED_ID_PLACEHOLDER
  );
}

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

export function readCategoriesFixture(): CategoriesFixture | null {
  try {
    return JSON.parse(readFileSync(CATEGORIES_FIXTURE_PATH, 'utf8')) as CategoriesFixture;
  } catch {
    return null;
  }
}

const UUID_GLOBAL_PATTERN =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const UUID_SINGLE_PATTERN =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/** Linha de seed do golden; `id` é o UUID EFÊMERO desta execução. */
export interface CategoriesSeedRow {
  id: string;
  name: string;
  type: 'income' | 'expense';
  color: string;
  usageCount: number;
}

/**
 * Identidade de DADOS de UMA execução de UM arquivo de teste.
 *
 * A fixture congela UUIDs (dono e linhas). Reutilizá-los em dois specs que
 * rodam em paralelo no mesmo `CLIENTE_DB` colide em `categories_pkey` (e um
 * `DELETE` por dono apaga as linhas do outro). Por isso cada arquivo gera
 * UUIDs efêmeros próprios: o banco nunca compartilha linha, e o dono do JWT é
 * o MESMO usuário semeado. A comparação continua integral (status + body): os
 * ids efêmeros são traduzidos de volta para os ids congelados da fixture por
 * um mapa bijetivo FECHADO — id devolvido fora do mapa não é traduzido e faz a
 * divergência aparecer, em vez de mascarar drift.
 */
export interface CategoriesIdentity {
  readonly userA: string;
  readonly userB: string;
  readonly seedRows: readonly CategoriesSeedRow[];
  readonly foreignId: string;
  readonly freeId: string;
  /** UUID congelado (fixture) -> UUID efêmero usado no banco desta execução. */
  ephemeralId(frozenId: string): string;
  /** UUID efêmero -> UUID congelado (comparação contra a fixture). */
  frozenId(ephemeralId: string): string;
  /** Reescreve os UUIDs congelados de um path para os efêmeros desta execução. */
  rewritePath(pathValue: string): string;
  /** Traduz ids efêmeros de volta aos congelados, preservando status e o resto. */
  toFrozenOutcome(outcome: NormalizedOutcome): NormalizedOutcome;
}

/** Primeiro UUID do path congelado de um caso (path sem id é erro de fixture). */
export function firstUuidInPath(definition: CategoriesCase): string {
  const match = definition.request.path.match(UUID_SINGLE_PATTERN);
  if (!match) throw new Error(`path sem UUID: ${definition.request.path}`);
  return match[0];
}

/** Todos os ids de linha congelados citados pela fixture (lista + paths). */
function collectFrozenIds(source: CategoriesFixture): string[] {
  const ids = new Set<string>();
  const list = source.casos['listar próprio']?.antes.body as
    | { data?: Array<{ id?: unknown }> }
    | undefined;
  for (const row of list?.data ?? []) {
    if (typeof row.id === 'string') ids.add(row.id.toLowerCase());
  }
  for (const definition of Object.values(source.casos)) {
    for (const match of definition.request.path.matchAll(UUID_GLOBAL_PATTERN)) {
      ids.add(match[0].toLowerCase());
    }
  }
  return [...ids];
}

/** Troca strings traduzíveis em profundidade; string não mapeada fica intacta. */
function mapJsonStrings(
  value: unknown,
  translate: (input: string) => string | null,
): unknown {
  if (typeof value === 'string') return translate(value) ?? value;
  if (Array.isArray(value)) return value.map((item) => mapJsonStrings(item, translate));
  if (value !== null && typeof value === 'object') {
    const mapped: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      mapped[key] = mapJsonStrings(item, translate);
    }
    return mapped;
  }
  return value;
}

export function createCategoriesIdentity(source: CategoriesFixture): CategoriesIdentity {
  const userA = randomUUID();
  const userB = randomUUID();

  const ephemeralByFrozen = new Map<string, string>();
  for (const frozen of collectFrozenIds(source)) {
    if (!ephemeralByFrozen.has(frozen)) ephemeralByFrozen.set(frozen, randomUUID());
  }
  const frozenByEphemeral = new Map<string, string>();
  for (const [frozen, ephemeral] of ephemeralByFrozen) {
    frozenByEphemeral.set(ephemeral, frozen);
  }

  const ephemeralId = (frozenIdValue: string): string => {
    const mapped = ephemeralByFrozen.get(frozenIdValue.toLowerCase());
    if (!mapped) throw new Error(`UUID congelado sem mapeamento efêmero: ${frozenIdValue}`);
    return mapped;
  };
  const frozenId = (ephemeralIdValue: string): string => {
    const mapped = frozenByEphemeral.get(ephemeralIdValue.toLowerCase());
    if (!mapped) throw new Error(`UUID efêmero sem origem congelada: ${ephemeralIdValue}`);
    return mapped;
  };

  const list = source.casos['listar próprio'].antes.body as { data: CategoriesSeedRow[] };
  const seedRows = list.data.map((row) => ({ ...row, id: ephemeralId(row.id) }));

  return {
    userA,
    userB,
    seedRows,
    foreignId: ephemeralId(firstUuidInPath(source.casos['atualizar estrangeiro'])),
    freeId: ephemeralId(firstUuidInPath(source.casos['excluir sem uso'])),
    ephemeralId,
    frozenId,
    rewritePath: (pathValue) =>
      pathValue.replace(UUID_GLOBAL_PATTERN, (match) => ephemeralId(match)),
    toFrozenOutcome: (outcome) => ({
      status: outcome.status,
      body: mapJsonStrings(
        outcome.body,
        (text) => frozenByEphemeral.get(text.toLowerCase()) ?? null,
      ),
    }),
  };
}

/**
 * Semeia as 12 linhas do golden + a linha estrangeira de B. O `DELETE` e os
 * `INSERT`s usam APENAS os UUIDs efêmeros desta identidade: duas execuções
 * concorrentes não compartilham linha nem disputam a PK.
 */
export async function seedCategories(pool: Pool, identity: CategoriesIdentity): Promise<void> {
  await pool.query(
    'DELETE FROM cliente.transactions WHERE user_id = ANY($1::uuid[])',
    [[identity.userA, identity.userB]],
  );
  await pool.query(
    'DELETE FROM cliente.categories WHERE user_id = ANY($1::uuid[])',
    [[identity.userA, identity.userB]],
  );
  for (const row of identity.seedRows) {
    await pool.query(
      `INSERT INTO cliente.categories (id, user_id, name, type, color_hex)
       VALUES ($1, $2, $3, $4, $5)`,
      [row.id, identity.userA, row.name, row.type, row.color],
    );
  }
  await pool.query(
    `INSERT INTO cliente.categories (id, user_id, name, type)
     VALUES ($1, $2, 'Do B', 'expense')`,
    [identity.foreignId, identity.userB],
  );
}

/** Cria `Golden Livre` (id efêmero) só no passo do DELETE, como a captura fez. */
export async function ensureFreeCategory(
  pool: Pool,
  identity: CategoriesIdentity,
): Promise<void> {
  await pool.query(
    `INSERT INTO cliente.categories (id, user_id, name, type)
     VALUES ($1, $2, 'Golden Livre', 'expense')
     ON CONFLICT (id) DO NOTHING`,
    [identity.freeId, identity.userA],
  );
}

/** Remove só as linhas dos usuários efêmeros desta execução. */
export async function cleanupCategories(
  pool: Pool,
  identity: CategoriesIdentity,
): Promise<void> {
  await pool.query(
    'DELETE FROM cliente.transactions WHERE user_id = ANY($1::uuid[])',
    [[identity.userA, identity.userB]],
  );
  await pool.query(
    'DELETE FROM cliente.categories WHERE user_id = ANY($1::uuid[])',
    [[identity.userA, identity.userB]],
  );
}

/**
 * Congelar exige `status: frozen`, aprovador na allow-list, data e artefato.
 * Fixture `draft` NUNCA autoriza declarar RF-06 concluído.
 */
export function isFrozenByHumans(source: CategoriesFixture | null): boolean {
  if (!source) return false;
  if (source.status !== FROZEN_BY_HUMANS) return false;
  const approval = source.aprovacao;
  if (!approval) return false;
  if (!APPROVERS.includes(approval.aprovado_por as Approver)) return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(approval.data ?? '')) return false;
  if (typeof approval.artefato !== 'string' || approval.artefato.trim() === '') return false;
  return true;
}

/** Estação "depois" só roda com fixture congelada por humano. */
export function canCompareAfter(source: CategoriesFixture | null): boolean {
  return isFrozenByHumans(source);
}

const DATA_CUT_PATTERN = /\b(?:DROP\s+(?:TABLE|SCHEMA)|DELETE\s+FROM|TRUNCATE)\b/i;

export function assertNoDataCut(sql: string, origem: string): void {
  const match = DATA_CUT_PATTERN.exec(sql);
  if (match) throw new Error(`corte de dados proibido em ${origem}: "${match[0]}"`);
}
