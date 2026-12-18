// Vista en tiempo real: consultas ShopifyQL de "ahora" (últimos minutos) y de hoy, lectura de sus filas y suma de varias tiendas.
import type { AnalyticsMetric, AnalyticsRow, LivePoint, LiveView } from '@erp/contracts';
import { groupQuery, mergeRows, num, readGroup, round, type Row } from './analytics.queries.js';

const TODAY = 'SINCE today UNTIL today';
/** Shopify cuenta como "ahora mismo" los visitantes de los últimos 5 minutos y el comportamiento de los últimos 10. */
const NOW = 'SINCE -5min UNTIL now';
const RECENT = 'SINCE -10min UNTIL now';
/** Lugares por capa del globo (los más concurridos). */
const POINT_LIMIT = 200;

export type LiveQueries = Record<'visitorsNow' | 'behavior' | 'sales' | 'sessions' | 'customers' | 'sessionsByLocation' | 'salesByProduct' | 'visitors' | 'orderPoints', string>;

export function liveQueries(): LiveQueries {
  const geo = (metric: string, period: string) =>
    `FROM sessions SHOW ${metric} GROUP BY session_country, session_city, session_latitude, session_longitude ${period} ORDER BY ${metric} DESC LIMIT ${POINT_LIMIT}`;
  return {
    visitorsNow: `FROM sessions SHOW online_store_visitors ${NOW}`,
    behavior: `FROM sessions SHOW sessions_with_cart_additions, sessions_that_reached_checkout, sessions_that_completed_checkout ${RECENT}`,
    sales: `FROM sales SHOW total_sales, orders TIMESERIES hour ${TODAY}`,
    sessions: `FROM sessions SHOW sessions TIMESERIES hour ${TODAY}`,
    customers: `FROM sales SHOW new_customers, returning_customers ${TODAY}`,
    sessionsByLocation: groupQuery('sessionsByLocation', TODAY),
    salesByProduct: groupQuery('salesByProduct', TODAY),
    visitors: geo('sessions', NOW),
    // Los pedidos no traen coordenadas: se ubican por la sesión que completó el pago.
    orderPoints: geo('sessions_that_completed_checkout', TODAY),
  };
}

type Hourly = { at: string; values: Record<string, number> };

export type ShopLive = {
  visitorsNow: number;
  behavior: LiveView['behavior'];
  hourly: Hourly[];
  customers: LiveView['customers'];
  sessionsByLocation: AnalyticsRow[];
  salesByProduct: AnalyticsRow[];
  visitors: LivePoint[];
  orderPoints: LivePoint[];
};

function readPoints(rows: Row[], metric: string): LivePoint[] {
  return rows.flatMap((r) => {
    const lat = Number(r.session_latitude);
    const lng = Number(r.session_longitude);
    const count = num(r[metric]);
    if (!r.session_latitude || !r.session_longitude || !Number.isFinite(lat) || !Number.isFinite(lng) || count <= 0) return [];
    return [{ lat, lng, count, label: [r.session_city, r.session_country].filter(Boolean).join(', ') || 'Desconocido' }];
  });
}

export function parseShopLive(rows: Record<keyof LiveQueries, Row[]>): ShopLive {
  const b = rows.behavior[0] ?? {};
  const c = rows.customers[0] ?? {};
  // Ventas y sesiones por hora: mismas horas (hoy en la zona de la tienda), se juntan por hora.
  const hours = new Map<string, Record<string, number>>();
  for (const r of rows.sales) hours.set(r.hour ?? '', { ...hours.get(r.hour ?? ''), total_sales: num(r.total_sales), orders: num(r.orders) });
  for (const r of rows.sessions) hours.set(r.hour ?? '', { ...hours.get(r.hour ?? ''), sessions: num(r.sessions) });
  hours.delete('');
  return {
    visitorsNow: num(rows.visitorsNow[0]?.online_store_visitors),
    behavior: {
      activeCarts: num(b.sessions_with_cart_additions),
      checkingOut: num(b.sessions_that_reached_checkout),
      purchased: num(b.sessions_that_completed_checkout),
    },
    hourly: [...hours.entries()].sort(([a], [z]) => a.localeCompare(z)).map(([at, values]) => ({ at, values })),
    customers: { new: num(c.new_customers), returning: num(c.returning_customers) },
    sessionsByLocation: readGroup('sessionsByLocation', rows.sessionsByLocation),
    salesByProduct: readGroup('salesByProduct', rows.salesByProduct),
    visitors: readPoints(rows.visitors, 'sessions'),
    orderPoints: readPoints(rows.orderPoints, 'sessions_that_completed_checkout'),
  };
}

/** Mismo lugar en varias tiendas: se suma. */
function mergePoints(list: LivePoint[][]): LivePoint[] {
  const map = new Map<string, LivePoint>();
  for (const points of list)
    for (const p of points) {
      const key = `${p.lat.toFixed(3)},${p.lng.toFixed(3)}`;
      const hit = map.get(key);
      map.set(key, hit ? { ...hit, count: hit.count + p.count } : { ...p });
    }
  return [...map.values()].sort((a, b) => b.count - a.count).slice(0, POINT_LIMIT);
}

/** Suma de varias tiendas (las horas se alinean por posición: "hoy" tiene las mismas 24 en cada una). */
export function buildLive(list: ShopLive[]): Omit<LiveView, 'at' | 'currency' | 'timezone' | 'shops'> {
  const base = list.reduce((a, s) => (s.hourly.length > a.length ? s.hourly : a), [] as Hourly[]);
  const metric = (k: string): AnalyticsMetric => {
    const series = base.map((h, i) => ({ at: h.at, previousAt: null, value: round(list.reduce((t, s) => t + (s.hourly[i]?.values[k] ?? 0), 0)), previousValue: null }));
    return { value: round(series.reduce((t, p) => t + (p.value ?? 0), 0)), previous: null, series };
  };
  const add = (f: (s: ShopLive) => number) => list.reduce((t, s) => t + f(s), 0);
  return {
    visitorsNow: add((s) => s.visitorsNow),
    totalSales: metric('total_sales'),
    sessions: metric('sessions'),
    orders: metric('orders'),
    behavior: {
      activeCarts: add((s) => s.behavior.activeCarts),
      checkingOut: add((s) => s.behavior.checkingOut),
      purchased: add((s) => s.behavior.purchased),
    },
    sessionsByLocation: mergeRows(list.map((s) => s.sessionsByLocation)),
    salesByProduct: mergeRows(list.map((s) => s.salesByProduct)),
    customers: { new: add((s) => s.customers.new), returning: add((s) => s.customers.returning) },
    visitors: mergePoints(list.map((s) => s.visitors)),
    orderPoints: mergePoints(list.map((s) => s.orderPoints)),
  };
}
