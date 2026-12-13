import { AdminReadError } from './errors';
import type {
  CountTenantsInput,
  ListAuditPageInput,
  ListPendingInvitesInput,
  ListTenantsInput,
  ListTenantSwitchesInput,
  MrrSummaryInput,
  NormalizedCountTenantsInput,
  NormalizedListAuditPageInput,
  NormalizedListPendingInvitesInput,
  NormalizedListTenantsInput,
  NormalizedListTenantSwitchesInput,
  NormalizedMrrSummaryInput,
  NormalizedUsageSeriesInput,
  UsageSeriesInput,
} from './types';

/**
 * Paridade literal (RESEARCH §3.1): clamps cortam no servidor, whitelists
 * rejeitam com o rótulo vigente. Funções puras, sem I/O.
 */

const TENANT_SORTS = ['created_at', 'name', 'plan', 'status'] as const;
const TENANT_STATUSES = ['trial', 'active', 'past_due', 'canceled'] as const;
const AUDIT_ACTIONS = [
  'grant_admin', 'revoke_admin', 'change_plan', 'tenant_status_changed',
  'quota_override', 'grant_super_admin', 'revoke_super_admin', 'mfa_enrolled', 'other',
] as const;

export function clampLimit(value: number | undefined): number {
  return Math.min(Math.max(value ?? 20, 1), 100);
}

export function clampOffset(value: number | undefined): number {
  return Math.max(value ?? 0, 0);
}

function trimmedOrUndefined(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

export function normalizeListTenants(input: ListTenantsInput): NormalizedListTenantsInput {
  const sort = (input.sort?.trim().toLowerCase() || 'created_at');
  if (!(TENANT_SORTS as readonly string[]).includes(sort)) {
    throw new AdminReadError('tenant-sort-invalid', 400);
  }
  const dir = (input.dir?.trim().toLowerCase() || 'desc');
  if (dir !== 'asc' && dir !== 'desc') {
    throw new AdminReadError('tenant-sort-invalid', 400);
  }
  const status = trimmedOrUndefined(input.status);
  if (status !== undefined && !(TENANT_STATUSES as readonly string[]).includes(status)) {
    throw new AdminReadError('tenant-status-invalid', 400);
  }
  return {
    search: trimmedOrUndefined(input.search),
    status,
    sort,
    dir,
    limit: clampLimit(input.limit),
    offset: clampOffset(input.offset),
  };
}

export function normalizeCountTenants(input: CountTenantsInput): NormalizedCountTenantsInput {
  const status = trimmedOrUndefined(input.status);
  if (status !== undefined && !(TENANT_STATUSES as readonly string[]).includes(status)) {
    throw new AdminReadError('tenant-status-invalid', 400);
  }
  return { search: trimmedOrUndefined(input.search), status };
}

export function normalizeListAuditPage(input: ListAuditPageInput): NormalizedListAuditPageInput {
  const action = trimmedOrUndefined(input.action);
  if (action !== undefined && !(AUDIT_ACTIONS as readonly string[]).includes(action)) {
    throw new AdminReadError('tenant-audit-action-invalid', 400);
  }
  return {
    tenant: input.tenant || undefined,
    action,
    limit: clampLimit(input.limit),
    offset: clampOffset(input.offset),
  };
}

export function normalizeListTenantSwitches(
  input: ListTenantSwitchesInput,
): NormalizedListTenantSwitchesInput {
  return {
    tenant: input.tenant || undefined,
    limit: clampLimit(input.limit),
    offset: clampOffset(input.offset),
  };
}

export function normalizeListPendingInvites(
  input: ListPendingInvitesInput,
): NormalizedListPendingInvitesInput {
  return { limit: clampLimit(input.limit), offset: clampOffset(input.offset) };
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseMonth(value: string): { year: number; month: number } | undefined {
  const match = DATE_RE.exec(value);
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return undefined;
  return { year, month };
}

function formatMonth(year: number, month: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-01`;
}

function shiftMonths(year: number, month: number, delta: number): { year: number; month: number } {
  const total = year * 12 + (month - 1) + delta;
  return { year: Math.floor(total / 12), month: (total % 12) + 1 };
}

/** Mês corrente em America/Sao_Paulo, truncado (paridade `0071`/`0064`). */
export function currentCompetenciaSp(now: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(now);
  const year = Number(parts.find((p) => p.type === 'year')?.value);
  const month = Number(parts.find((p) => p.type === 'month')?.value);
  return formatMonth(year, month);
}

/**
 * Janela da série: `to` default = mês SP corrente; `from` default = `to` - 11
 * meses (12 competências). Fora da faixa (to < from, > 24 meses, data inválida)
 * => `usage-range-invalid`, como `0071:103-115`.
 */
export function resolveUsageSeriesWindow(
  input: UsageSeriesInput,
  now: Date,
): NormalizedUsageSeriesInput {
  const toParsed = input.to ? parseMonth(input.to) : undefined;
  if (input.to && !toParsed) throw new AdminReadError('usage-range-invalid', 400);
  const to = toParsed ?? parseMonth(currentCompetenciaSp(now))!;
  const fromParsed = input.from ? parseMonth(input.from) : undefined;
  if (input.from && !fromParsed) throw new AdminReadError('usage-range-invalid', 400);
  const from = fromParsed ?? shiftMonths(to.year, to.month, -11);
  const months = (to.year - from.year) * 12 + (to.month - from.month) + 1;
  if (months < 1 || months > 24) throw new AdminReadError('usage-range-invalid', 400);
  return {
    from: formatMonth(from.year, from.month),
    to: formatMonth(to.year, to.month),
    tenant: input.tenant || undefined,
  };
}

export function resolveMrrCompetencia(input: MrrSummaryInput, now: Date): NormalizedMrrSummaryInput {
  if (!input.competencia) return { competencia: currentCompetenciaSp(now) };
  const parsed = parseMonth(input.competencia);
  if (!parsed) throw new AdminReadError('admin-read-invalid-request', 400, 'competencia');
  return { competencia: formatMonth(parsed.year, parsed.month) };
}

/** Escape de LIKE literal (0039): `\`, `%`, `_` escapados com `\`. */
export function escapeLikePattern(term: string): string {
  return `%${term.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
}
