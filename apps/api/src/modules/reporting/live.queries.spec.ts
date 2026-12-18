import { describe, expect, it } from 'vitest';
import type { Row } from './analytics.queries.js';
import { buildLive, liveQueries, type LiveQueries, parseShopLive } from './live.queries.js';

const empty = () => Object.fromEntries(Object.keys(liveQueries()).map((k) => [k, []])) as unknown as Record<keyof LiveQueries, Row[]>;

function shop(n: number) {
  const rows = empty();
  rows.visitorsNow = [{ online_store_visitors: String(n) }];
  rows.behavior = [{ sessions_with_cart_additions: String(n), sessions_that_reached_checkout: '1', sessions_that_completed_checkout: '0' }];
  rows.sales = [
    { hour: '2026-12-17T05:00:00Z', total_sales: '0', orders: '0' },
    { hour: '2026-12-17T06:00:00Z', total_sales: String(10 * n), orders: String(n) },
  ];
  rows.sessions = [
    { hour: '2026-12-17T05:00:00Z', sessions: '1' },
    { hour: '2026-12-17T06:00:00Z', sessions: String(n) },
  ];
  rows.customers = [{ new_customers: '1', returning_customers: String(n) }];
  rows.sessionsByLocation = [{ session_country: 'Peru', session_region: 'Arequipa', session_city: 'Camaná', sessions: String(n) }];
  rows.visitors = [
    { session_country: 'Peru', session_city: 'Camaná', session_latitude: '-16.6228', session_longitude: '-72.7158', sessions: String(n) },
    { session_country: null, session_city: null, session_latitude: null, session_longitude: null, sessions: '5' }, // sin ubicación: no va al globo
  ];
  return parseShopLive(rows);
}

describe('vista en tiempo real', () => {
  it('consultas: ahora = últimos 5 min (visitantes) y 10 min (comportamiento); el resto, hoy', () => {
    const q = liveQueries();
    expect(q.visitorsNow).toBe('FROM sessions SHOW online_store_visitors SINCE -5min UNTIL now');
    expect(q.behavior).toContain('SINCE -10min UNTIL now');
    expect(q.sales).toBe('FROM sales SHOW total_sales, orders TIMESERIES hour SINCE today UNTIL today');
    expect(q.orderPoints).toContain('SHOW sessions_that_completed_checkout GROUP BY session_country, session_city, session_latitude, session_longitude SINCE today');
  });

  it('una tienda: totales del día, series por hora y lugares con coordenadas', () => {
    const d = buildLive([shop(2)]);
    expect(d.visitorsNow).toBe(2);
    expect(d.behavior).toEqual({ activeCarts: 2, checkingOut: 1, purchased: 0 });
    expect(d.totalSales).toMatchObject({ value: 20, previous: null });
    expect(d.totalSales.series.map((p) => p.value)).toEqual([0, 20]);
    expect(d.sessions.value).toBe(3);
    expect(d.customers).toEqual({ new: 1, returning: 2 });
    expect(d.sessionsByLocation).toEqual([{ label: 'Peru · Arequipa · Camaná', value: 2 }]);
    expect(d.visitors).toEqual([{ lat: -16.6228, lng: -72.7158, count: 2, label: 'Camaná, Peru' }]);
  });

  it('varias tiendas se suman (también el mismo lugar del globo)', () => {
    const d = buildLive([shop(1), shop(3)]);
    expect(d.visitorsNow).toBe(4);
    expect(d.orders.value).toBe(4);
    expect(d.sessions.series.map((p) => p.value)).toEqual([2, 4]);
    expect(d.visitors).toEqual([{ lat: -16.6228, lng: -72.7158, count: 4, label: 'Camaná, Peru' }]);
    expect(buildLive([]).totalSales).toEqual({ value: 0, previous: null, series: [] });
  });
});
