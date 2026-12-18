import { describe, expect, it } from 'vitest';
import { formatDateRange, matchPreset, resolveCompare, resolvePeriod, resolveShopifyqlDate, todayIn } from './report-dates';

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const iso = (r: { start: Date; end: Date } | null) => r && [r.start.toISOString().slice(0, 10), r.end.toISOString().slice(0, 10)];

describe('fechas de ShopifyQL', () => {
  const today = d('2026-12-18'); // viernes

  it('hoy en la zona de la tienda', () => {
    // 03:00 UTC del 18 = 22:00 del 17 en Nueva York.
    expect(todayIn('America/New_York', new Date('2026-12-18T03:00:00Z')).toISOString().slice(0, 10)).toBe('2026-12-17');
  });

  it('expresiones relativas, funciones y fechas', () => {
    const r = (e: string) => resolveShopifyqlDate(e, today)?.toISOString().slice(0, 10);
    expect(r('today')).toBe('2026-12-18');
    expect(r('yesterday')).toBe('2026-12-17');
    expect(r('-7d')).toBe('2026-12-11');
    expect(r('startOfDay(-7d)')).toBe('2026-12-11');
    expect(r('startOfMonth(-1m)')).toBe('2026-11-01');
    expect(r('endOfMonth(-1m)')).toBe('2026-11-30');
    expect(r('startOfWeek(0w)')).toBe('2026-12-14');
    expect(r('endOfYear(-1y)')).toBe('2025-12-31');
    expect(r('startOfQuarter(0q)')).toBe('2026-10-01');
    expect(r('2026-02-03')).toBe('2026-02-03');
    expect(r('algo raro')).toBeUndefined();
  });

  it('periodo y comparación como en Shopify (11–18 dic contra 3–10 dic)', () => {
    const range = resolvePeriod({ since: 'startOfDay(-7d)', until: 'today' }, today);
    expect(iso(range)).toEqual(['2026-12-11', '2026-12-18']);
    expect(iso(resolveCompare('previous_period', range, today))).toEqual(['2026-12-03', '2026-12-10']);
    expect(iso(resolveCompare('previous_year', range, today))).toEqual(['2025-12-11', '2025-12-18']);
    expect(iso(resolveCompare('2026-11-01 UNTIL 2026-11-10', range, today))).toEqual(['2026-11-01', '2026-11-10']);
    expect(iso(resolvePeriod({ during: 'last_month' }, today))).toEqual(['2026-11-01', '2026-11-30']);
    expect(formatDateRange(range!)).toBe('11–18 dic 2026');
    expect(formatDateRange({ start: d('2026-11-28'), end: d('2026-12-05') })).toBe('28 nov – 5 dic 2026');
    expect(formatDateRange({ start: d('2025-12-28'), end: d('2026-01-03') })).toBe('28 dic 2025 – 3 ene 2026');
    expect(formatDateRange({ start: today, end: today })).toBe('18 dic 2026');
    expect(matchPreset({ since: 'startOfDay(-7d)', until: 'today' })?.label).toBe('Últimos 7 días');
    expect(matchPreset({ since: '-7d', until: 'today' })).toBeNull();
  });
});
