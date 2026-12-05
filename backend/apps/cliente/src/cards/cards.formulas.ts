import { BadRequestException } from '@nestjs/common';
import type { InvoiceStatus } from '@shared/v1';

/**
 * Lógica pura do domínio `cards`: cêntimos inteiros, dia civil local (D-04),
 * roteamento por ciclo (RN02) e divisão exata (RN03). Sem DB, sem float.
 */

export function todayLocalISO(now: Date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function assertSafeCents(value: number): number {
  if (!Number.isInteger(value) || !Number.isSafeInteger(value) || value < 0) {
    throw new BadRequestException('amountCents: cents devem ser inteiros seguros (>= 0)');
  }
  return value;
}

/** `SUM(bigint)` volta como string; fora de 2^53 falha alto, nunca arredonda. */
export function centsFromDatabase(value: string | number | null | undefined): number {
  const parsed = typeof value === 'number' ? value : Number(value ?? 0);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new Error('cards: valor monetário fora da faixa inteira segura');
  }
  return parsed;
}

export function splitInstallmentsExact(totalCents: number, count: number): number[] {
  assertSafeCents(totalCents);
  if (!Number.isInteger(count) || count < 2 || count > 24) {
    throw new BadRequestException('count: parcelas devem ser inteiras 2..24');
  }
  const base = Math.floor(totalCents / count);
  const remainder = totalCents - base * count;
  return Array.from({ length: count }, (_, index) => (index === 0 ? base + remainder : base));
}

function daysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate();
}

function iso(year: number, monthIndex: number, day: number): string {
  const date = new Date(year, monthIndex, day);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function parseDate(input: string): { year: number; month: number; day: number } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input)) throw new BadRequestException('date: YYYY-MM-DD');
  const [year, month, day] = input.split('-').map(Number);
  return { year, month: month - 1, day };
}

/** RN02: compra em dia >= fechamento vai para o ciclo subsequente. */
export function routeInvoiceCycle(purchase: string, closingDay: number, dueDay: number): {
  periodStart: string;
  periodEnd: string;
  dueDate: string;
} {
  const { year, month, day } = parseDate(purchase);
  const effectiveClosing = Math.min(closingDay, daysInMonth(year, month));
  const next = day >= effectiveClosing;
  const closeMonth = next ? (month + 1) % 12 : month;
  const closeYear = next ? year + (month === 11 ? 1 : 0) : year;
  const periodEnd = iso(closeYear, closeMonth, Math.min(closingDay, daysInMonth(closeYear, closeMonth)));

  const previousMonth = (closeMonth + 11) % 12;
  const previousYear = closeMonth === 0 ? closeYear - 1 : closeYear;
  const previousClosing = Math.min(closingDay, daysInMonth(previousYear, previousMonth));
  const periodStart =
    previousClosing >= daysInMonth(previousYear, previousMonth)
      ? iso(closeYear, closeMonth, 1)
      : iso(previousYear, previousMonth, previousClosing + 1);

  const dueInCloseMonth = dueDay > closingDay;
  const dueMonth = dueInCloseMonth ? closeMonth : (closeMonth + 1) % 12;
  const dueYear = dueInCloseMonth ? closeYear : closeYear + (closeMonth === 11 ? 1 : 0);
  const dueDate = iso(dueYear, dueMonth, Math.min(dueDay, daysInMonth(dueYear, dueMonth)));
  return { periodStart, periodEnd, dueDate };
}

/** Só as transições congeladas: paid ← (open|closed) e open ← closed. */
export function assertInvoiceTransition(from: InvoiceStatus, to: InvoiceStatus): InvoiceStatus {
  if (from === 'paid' && to !== 'paid') throw new Error('invoice-paid-locked');
  const allowed =
    (to === 'paid' && (from === 'open' || from === 'closed')) ||
    (to === 'open' && from === 'closed');
  if (!allowed) throw new Error('invoice-status-locked');
  return to;
}

/** D-04: competência e liquidação usam o dia civil local, nunca serialização UTC. */
export function localDateOrDefault(value: string | undefined, today: string = todayLocalISO()): string {
  return value ?? today;
}

/** Soma mês a mês em ISO, com clamp de fim de mês. */
export function addMonthsLocalISO(dateISO: string, months: number): string {
  const { year, month, day } = parseDate(dateISO);
  const base = new Date(year, month + months, 1);
  const lastDay = daysInMonth(base.getFullYear(), base.getMonth());
  base.setDate(Math.min(day, lastDay));
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${base.getFullYear()}-${pad(base.getMonth() + 1)}-${pad(base.getDate())}`;
}
