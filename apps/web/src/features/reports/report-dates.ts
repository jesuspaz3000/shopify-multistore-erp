// Fechas de un periodo de ShopifyQL (SINCE/UNTIL/DURING, COMPARE TO) para mostrarlas como Shopify: "11–18 dic 2026".
import { SHOPIFYQL_PERIOD_PRESETS, type ShopifyqlPeriod } from '@erp/contracts';

export type DateRange = { start: Date; end: Date };

const DAY = 86_400_000;
const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d));
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY);
/** Suma meses sin pasarse del último día (31 mar − 1 mes = 28/29 feb). */
function addMonths(d: Date, n: number): Date {
  const first = utc(d.getUTCFullYear(), d.getUTCMonth() + n, 1);
  const last = utc(first.getUTCFullYear(), first.getUTCMonth() + 1, 0).getUTCDate();
  return utc(first.getUTCFullYear(), first.getUTCMonth(), Math.min(d.getUTCDate(), last));
}

/** El día de hoy en la zona de la tienda (como fecha UTC a medianoche). */
export function todayIn(timezone: string | null, now: Date): Date {
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: timezone ?? 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now).split('-').map(Number);
  return utc(y!, m! - 1, d!);
}

type Unit = 'd' | 'w' | 'm' | 'q' | 'y';
const shift = (d: Date, n: number, unit: Unit) =>
  unit === 'd' ? addDays(d, n) : unit === 'w' ? addDays(d, 7 * n) : addMonths(d, unit === 'm' ? n : unit === 'q' ? 3 * n : 12 * n);

function startOf(d: Date, unit: Unit): Date {
  switch (unit) {
    case 'd':
      return d;
    case 'w':
      return addDays(d, -((d.getUTCDay() + 6) % 7)); // la semana empieza el lunes
    case 'm':
      return utc(d.getUTCFullYear(), d.getUTCMonth(), 1);
    case 'q':
      return utc(d.getUTCFullYear(), d.getUTCMonth() - (d.getUTCMonth() % 3), 1);
    case 'y':
      return utc(d.getUTCFullYear(), 0, 1);
  }
}
function endOf(d: Date, unit: Unit): Date {
  if (unit === 'd') return d;
  if (unit === 'w') return addDays(startOf(d, 'w'), 6);
  return addDays(shift(startOf(d, unit), 1, unit), -1);
}

const UNITS: Record<string, Unit> = { day: 'd', week: 'w', month: 'm', quarter: 'q', year: 'y' };

/** today, yesterday, -7d, startOfDay(-7d), endOfMonth(-1m), 2026-12-01… (null si no la entendemos). */
export function resolveShopifyqlDate(expr: string, today: Date): Date | null {
  const e = expr.trim().replace(/^'(.*)'$/, '$1');
  if (/^(today|now)$/i.test(e)) return today;
  if (/^yesterday$/i.test(e)) return addDays(today, -1);
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(e);
  if (iso) return utc(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
  const rel = /^(-?\d+)([dwmqy])$/i.exec(e);
  if (rel) return shift(today, Number(rel[1]), rel[2]!.toLowerCase() as Unit);
  const fn = /^(startOf|endOf)(day|week|month|quarter|year)\(\s*(-?\d+)\s*([dwmqy])\s*\)$/i.exec(e);
  if (!fn) return null;
  const unit = UNITS[fn[2]!.toLowerCase()]!;
  const moved = shift(today, Number(fn[3]), fn[4]!.toLowerCase() as Unit);
  return fn[1]!.toLowerCase() === 'startof' ? startOf(moved, unit) : endOf(moved, unit);
}

/** DURING last_month, this_year… */
function resolveDuring(name: string, today: Date): DateRange | null {
  const m = /^(this|last)_(week|month|quarter|year)$/i.exec(name.trim());
  if (m) {
    const unit = UNITS[m[2]!.toLowerCase()]!;
    const base = m[1]!.toLowerCase() === 'this' ? today : shift(today, -1, unit);
    return { start: startOf(base, unit), end: m[1]!.toLowerCase() === 'this' ? today : endOf(base, unit) };
  }
  if (/^today$/i.test(name)) return { start: today, end: today };
  if (/^yesterday$/i.test(name)) return { start: addDays(today, -1), end: addDays(today, -1) };
  return null;
}

export function resolvePeriod(period: ShopifyqlPeriod | null, today: Date): DateRange | null {
  if (!period) return null;
  if ('during' in period) return resolveDuring(period.during, today);
  const start = resolveShopifyqlDate(period.since, today);
  const end = period.until ? resolveShopifyqlDate(period.until, today) : today;
  return start && end ? { start, end } : null;
}

/** El periodo de COMPARE TO: previous_period (mismo largo, justo antes), previous_year o fechas. */
export function resolveCompare(compare: string | null, range: DateRange | null, today: Date): DateRange | null {
  if (!compare) return null;
  const c = compare.trim();
  if (/^previous_period$/i.test(c) && range) {
    const days = Math.round((range.end.getTime() - range.start.getTime()) / DAY) + 1;
    return { start: addDays(range.start, -days), end: addDays(range.start, -1) };
  }
  if (/^previous_year/i.test(c) && range) return { start: addMonths(range.start, -12), end: addMonths(range.end, -12) };
  const [a, b] = c.split(/\s+UNTIL\s+/i);
  const start = a ? resolveShopifyqlDate(a, today) : null;
  const end = b ? resolveShopifyqlDate(b, today) : start;
  return start && end ? { start, end } : null;
}

const month = (d: Date) => new Intl.DateTimeFormat('es', { month: 'short', timeZone: 'UTC' }).format(d).replace('.', '');

/** "18 dic 2026", "11–18 dic 2026", "28 nov – 5 dic 2026", "28 dic 2025 – 3 ene 2026". */
export function formatDateRange({ start, end }: DateRange): string {
  const [d1, m1, y1] = [start.getUTCDate(), month(start), start.getUTCFullYear()];
  const [d2, m2, y2] = [end.getUTCDate(), month(end), end.getUTCFullYear()];
  if (start.getTime() === end.getTime()) return `${d1} ${m1} ${y1}`;
  if (y1 === y2 && start.getUTCMonth() === end.getUTCMonth()) return `${d1}–${d2} ${m2} ${y2}`;
  if (y1 === y2) return `${d1} ${m1} – ${d2} ${m2} ${y2}`;
  return `${d1} ${m1} ${y1} – ${d2} ${m2} ${y2}`;
}

const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, '').toLowerCase();

/** El periodo predefinido que coincide con la consulta ("Últimos 7 días"), si hay uno. */
export function matchPreset(period: ShopifyqlPeriod | null) {
  if (!period || 'during' in period) return null;
  return SHOPIFYQL_PERIOD_PRESETS.find((p) => norm(p.since) === norm(period.since) && norm(p.until) === norm(period.until ?? 'today')) ?? null;
}

/** "2026-12-18" para los campos de fecha. */
export const isoDate = (d: Date) => d.toISOString().slice(0, 10);
