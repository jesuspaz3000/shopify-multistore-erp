// Panel de control de Informes y estadísticas: consultas ShopifyQL, lectura de sus filas y suma de varias tiendas.
import {
  type AnalyticsCohort,
  type AnalyticsDashboard,
  type AnalyticsMetric,
  type AnalyticsQuery,
  type AnalyticsRow,
  type AnalyticsSummary,
  channelLabel,
  deviceLabel,
  FUNNEL_STEPS,
  growthRangeQuery,
  SALES_BREAKDOWN_KEYS,
  type SalesBreakdownKey,
  trafficTypeLabel,
} from '@erp/contracts';

export type Row = Record<string, string | null>;

// ---------- Consultas ----------

const GROUPS = {
  salesByChannel: { from: 'sales', metric: 'total_sales', dims: ['sales_channel'] },
  salesByProduct: { from: 'sales', metric: 'total_sales', dims: ['product_title'] },
  sessionsByDevice: { from: 'sessions', metric: 'sessions', dims: ['session_device_type'] },
  sessionsByLocation: { from: 'sessions', metric: 'sessions', dims: ['session_country', 'session_region', 'session_city'] },
  salesBySocialReferrer: { from: 'sales', metric: 'total_sales', dims: ['order_referrer_name'], where: "referring_medium = 'Social'" },
  sessionsByLandingPage: { from: 'sessions', metric: 'sessions', dims: ['landing_page_type', 'landing_page_path'] },
  sessionsBySocialSource: { from: 'sessions', metric: 'sessions', dims: ['referrer_name'], where: "referring_medium = 'Social'" },
  salesByReferrer: { from: 'sales', metric: 'total_sales', dims: ['order_referrer_source', 'order_referrer_name'] },
  sessionsByReferrer: { from: 'sessions', metric: 'sessions', dims: ['referrer_source', 'referrer_name', 'session_city'] },
  salesByPosLocation: { from: 'sales', metric: 'total_sales', dims: ['pos_location_name'], where: 'is_pos_sale = true' },
  salesByPosStaff: { from: 'sales', metric: 'total_sales', dims: ['staff_member_name'], where: 'is_pos_sale = true' },
} as const;
export type GroupName = keyof typeof GROUPS;
export const GROUP_NAMES = Object.keys(GROUPS) as GroupName[];

/** Filas por tarjeta agrupada (las demás tiendas se suman después). */
const GROUP_LIMIT = 10;

export type AnalyticsQueries = Record<'sales' | 'fulfilled' | 'sessions' | 'breakdown' | 'marketingSessions' | 'marketingSales' | 'sellThrough' | 'cohorts' | GroupName, string>;

/** Una tarjeta agrupada (ej. sesiones por ubicación) en un periodo ("SINCE today UNTIL today"). */
export function groupQuery(name: GroupName, period: string): string {
  const g: { from: string; metric: string; dims: readonly string[]; where?: string } = GROUPS[name];
  return `FROM ${g.from} SHOW ${g.metric} GROUP BY ${g.dims.join(', ')}${g.where ? ` WHERE ${g.where}` : ''} ${period} ORDER BY ${g.metric} DESC LIMIT ${GROUP_LIMIT}`;
}

/** Las consultas ShopifyQL del panel para el periodo elegido (comparado con el periodo anterior). */
export function analyticsQueries(range: AnalyticsQuery['range']): AnalyticsQueries {
  const { since, until, granularity } = growthRangeQuery(range);
  const period = `SINCE ${since} UNTIL ${until}`;
  const compare = `${period} COMPARE TO previous_period`;
  const series = (from: string, metrics: string) => `FROM ${from} SHOW ${metrics} TIMESERIES ${granularity} ${compare}`;
  const groups = Object.fromEntries(GROUP_NAMES.map((name) => [name, groupQuery(name, period)])) as Record<GroupName, string>;
  return {
    sales: series('sales', 'gross_sales, total_sales, orders, customers, returning_customers, average_order_value'),
    fulfilled: series('fulfillments', 'orders_fulfilled'),
    sessions: series('sessions', 'sessions, sessions_with_cart_additions, sessions_that_reached_checkout, sessions_that_completed_checkout'),
    breakdown: `FROM sales SHOW ${SALES_BREAKDOWN_KEYS.join(', ')} ${compare}`,
    marketingSessions: `FROM sessions SHOW sessions GROUP BY referring_channel, traffic_type ${period} ORDER BY sessions DESC LIMIT ${GROUP_LIMIT}`,
    marketingSales: `FROM sales SHOW total_sales GROUP BY referring_channel ${period} ORDER BY total_sales DESC LIMIT ${GROUP_LIMIT}`,
    // Tasa de venta directa = vendidas / (vendidas + las que quedan); se calcula aquí para no depender del formato de PERCENT.
    sellThrough: `FROM inventory SHOW inventory_units_sold, ending_inventory_units GROUP BY product_title, product_variant_title ${compare} ORDER BY inventory_units_sold DESC LIMIT 100`,
    // Cohortes: siempre los 12 meses anteriores al actual (como en Shopify).
    cohorts: 'FROM sales SHOW customers GROUP BY customer_cohort_month, months_since_first_purchase SINCE startOfMonth(-12m) UNTIL endOfMonth(-1m)',
    ...groups,
  };
}

// ---------- Lectura de una tienda ----------

export const num = (v: string | null | undefined) => (v == null || v === '' ? 0 : Number(v) || 0);

type SeriesPoint = { at: string; previousAt: string | null; cur: Record<string, number>; prev: Record<string, number> };

/** Una serie con sus métricas (las del periodo anterior vienen como comparison_<métrica>__previous_period). */
function readSeries(rows: Row[], granularity: 'hour' | 'day', metrics: string[], weighted: Record<string, string> = {}): SeriesPoint[] {
  return rows.map((r) => {
    const cur: Record<string, number> = {};
    const prev: Record<string, number> = {};
    for (const m of metrics) {
      cur[m] = num(r[m]);
      prev[m] = num(r[`comparison_${m}__previous_period`]);
    }
    // Promedios: se guardan multiplicados por su peso para poder sumar tiendas.
    for (const [m, weight] of Object.entries(weighted)) {
      cur[m] = num(r[m]) * cur[weight]!;
      prev[m] = num(r[`comparison_${m}__previous_period`]) * prev[weight]!;
    }
    return { at: r[granularity] ?? '', previousAt: r[`comparison_${granularity}__previous_period`] ?? null, cur, prev };
  });
}

const SOURCE_LABELS: Record<string, string> = { direct: 'Directo', unknown: 'Desconocido', search: 'Búsqueda', social: 'Redes sociales', email: 'Correo electrónico' };
const part = (v: string | null | undefined, dim: string): string | null => {
  if (v == null || v === '') return null;
  if (dim === 'session_device_type') return deviceLabel(v);
  if (dim.endsWith('referrer_source')) return SOURCE_LABELS[v.toLowerCase()] ?? v;
  return v;
};

export function readGroup(name: GroupName, rows: Row[]): AnalyticsRow[] {
  const g = GROUPS[name];
  return rows.map((r) => ({
    label: g.dims.map((d) => part(r[d], d)).filter(Boolean).join(' · ') || 'Desconocido',
    value: num(r[g.metric]),
  }));
}

export type ShopAnalytics = {
  sales: SeriesPoint[];
  fulfilled: SeriesPoint[];
  sessions: SeriesPoint[];
  breakdown: Record<SalesBreakdownKey, { value: number; previous: number }>;
  groups: Record<GroupName, AnalyticsRow[]>;
  marketing: { channel: string; trafficType: string | null; sales: number; sessions: number }[];
  sellThrough: { label: string; sold: number; ending: number; prevSold: number; prevEnding: number }[];
  cohorts: { month: string; offset: number; customers: number }[];
};

export function parseShopAnalytics(range: AnalyticsQuery['range'], rows: Record<keyof AnalyticsQueries, Row[]>): ShopAnalytics {
  const { granularity } = growthRangeQuery(range);
  const b = rows.breakdown[0] ?? {};
  const salesByChannel = new Map(rows.marketingSales.map((r) => [r.referring_channel ?? '', num(r.total_sales)]));
  const marketing = rows.marketingSessions.map((r) => ({
    channel: r.referring_channel ?? '',
    trafficType: r.traffic_type,
    sessions: num(r.sessions),
    sales: salesByChannel.get(r.referring_channel ?? '') ?? 0,
  }));
  // Canales con ventas pero sin sesiones en la lista.
  for (const [channel, sales] of salesByChannel) if (!marketing.some((m) => m.channel === channel)) marketing.push({ channel, trafficType: null, sessions: 0, sales });

  return {
    sales: readSeries(rows.sales, granularity, ['gross_sales', 'total_sales', 'orders', 'customers', 'returning_customers'], { average_order_value: 'orders' }),
    fulfilled: readSeries(rows.fulfilled, granularity, ['orders_fulfilled']),
    sessions: readSeries(rows.sessions, granularity, ['sessions', 'sessions_with_cart_additions', 'sessions_that_reached_checkout', 'sessions_that_completed_checkout']),
    breakdown: Object.fromEntries(SALES_BREAKDOWN_KEYS.map((k) => [k, { value: num(b[k]), previous: num(b[`comparison_${k}__previous_period`]) }])) as ShopAnalytics['breakdown'],
    groups: Object.fromEntries(GROUP_NAMES.map((n) => [n, readGroup(n, rows[n])])) as ShopAnalytics['groups'],
    marketing,
    sellThrough: rows.sellThrough.map((r) => ({
      label: [r.product_title, r.product_variant_title].filter(Boolean).join(' · '),
      sold: num(r.inventory_units_sold),
      ending: num(r.ending_inventory_units),
      prevSold: num(r.comparison_inventory_units_sold__previous_period),
      prevEnding: num(r.comparison_ending_inventory_units__previous_period),
    })),
    cohorts: rows.cohorts
      .filter((r) => r.customer_cohort_month)
      .map((r) => ({ month: r.customer_cohort_month!.slice(0, 7), offset: num(r.months_since_first_purchase), customers: num(r.customers) })),
  };
}

// ---------- Suma de tiendas y armado del panel ----------

export const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

/** Series de varias tiendas: mismo periodo, se suman punto a punto. */
function mergeSeries(list: SeriesPoint[][]): SeriesPoint[] {
  const base = list.reduce((a, b) => (b.length > a.length ? b : a), [] as SeriesPoint[]);
  return base.map((p, i) => {
    const cur: Record<string, number> = {};
    const prev: Record<string, number> = {};
    for (const s of list) {
      const q = s[i];
      if (!q) continue;
      for (const [k, v] of Object.entries(q.cur)) cur[k] = (cur[k] ?? 0) + v;
      for (const [k, v] of Object.entries(q.prev)) prev[k] = (prev[k] ?? 0) + v;
    }
    return { at: p.at, previousAt: p.previousAt, cur, prev };
  });
}

export function mergeRows(list: AnalyticsRow[][], limit = GROUP_LIMIT): AnalyticsRow[] {
  const map = new Map<string, number>();
  for (const rows of list) for (const r of rows) map.set(r.label, (map.get(r.label) ?? 0) + r.value);
  return [...map.entries()]
    .filter(([, value]) => value !== 0)
    .map(([label, value]) => ({ label, value: round(value) }))
    .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label, 'es'))
    .slice(0, limit);
}

const sum = (s: SeriesPoint[], k: string, side: 'cur' | 'prev') => s.reduce((t, p) => t + (p[side][k] ?? 0), 0);

/** Suma de una métrica (dinero o cantidad). */
function total(s: SeriesPoint[], k: string): AnalyticsMetric {
  return {
    value: round(sum(s, k, 'cur')),
    previous: round(sum(s, k, 'prev')),
    series: s.map((p) => ({ at: p.at, previousAt: p.previousAt, value: round(p.cur[k] ?? 0), previousValue: round(p.prev[k] ?? 0) })),
  };
}

/** Cociente de dos sumas (tasas y promedios); null sin denominador. */
function ratio(s: SeriesPoint[], top: string, bottom: string, digits = 4): AnalyticsMetric {
  const div = (a: number, b: number) => (b ? round(a / b, digits) : null);
  return {
    value: div(sum(s, top, 'cur'), sum(s, bottom, 'cur')),
    previous: div(sum(s, top, 'prev'), sum(s, bottom, 'prev')),
    series: s.map((p) => ({ at: p.at, previousAt: p.previousAt, value: div(p.cur[top] ?? 0, p.cur[bottom] ?? 0), previousValue: div(p.prev[top] ?? 0, p.prev[bottom] ?? 0) })),
  };
}

/** Los 12 meses anteriores al actual ("2026-11", "2026-10"...) del más antiguo al más reciente. */
export function cohortMonths(today: string): string[] {
  const [y, m] = today.split('-').map(Number);
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(Date.UTC(y!, m! - 1 - (12 - i), 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  });
}

function buildCohorts(list: ShopAnalytics['cohorts'][], today: string): AnalyticsCohort[] {
  const counts = new Map<string, number>();
  for (const rows of list) for (const r of rows) counts.set(`${r.month}|${r.offset}`, (counts.get(`${r.month}|${r.offset}`) ?? 0) + r.customers);
  return cohortMonths(today).map((month, i) => {
    const size = counts.get(`${month}|0`) ?? 0;
    // El cohorte más antiguo tiene 12 meses de historia (0..11); el último, solo el mes 0.
    const retention = Array.from({ length: 12 - i }, (_, offset) => (size ? round((counts.get(`${month}|${offset}`) ?? 0) / size, 4) : 0));
    return { month, customers: size, retention };
  });
}

type DashboardData = Omit<AnalyticsDashboard, 'range' | 'granularity' | 'currency' | 'timezone' | 'shops'>;

/** El panel con los datos de una o varias tiendas (misma moneda). `today` = AAAA-MM-DD en la zona de la tienda. */
export function buildDashboard(shops: ShopAnalytics[], today: string): DashboardData {
  const sales = mergeSeries(shops.map((s) => s.sales));
  const sessions = mergeSeries(shops.map((s) => s.sessions));
  const funnelKeys = ['sessions', 'sessions_with_cart_additions', 'sessions_that_reached_checkout', 'sessions_that_completed_checkout'];

  const marketing = new Map<string, { channel: string; trafficType: string | null; sales: number; sessions: number }>();
  for (const s of shops)
    for (const m of s.marketing) {
      const cur = marketing.get(m.channel) ?? { channel: m.channel, trafficType: m.trafficType, sales: 0, sessions: 0 };
      marketing.set(m.channel, { ...cur, trafficType: cur.trafficType ?? m.trafficType, sales: round(cur.sales + m.sales), sessions: cur.sessions + m.sessions });
    }

  const sell = new Map<string, { sold: number; ending: number; prevSold: number; prevEnding: number }>();
  for (const s of shops)
    for (const r of s.sellThrough) {
      const cur = sell.get(r.label) ?? { sold: 0, ending: 0, prevSold: 0, prevEnding: 0 };
      sell.set(r.label, { sold: cur.sold + r.sold, ending: cur.ending + r.ending, prevSold: cur.prevSold + r.prevSold, prevEnding: cur.prevEnding + r.prevEnding });
    }
  const rate = (sold: number, ending: number) => (sold + ending > 0 ? round(sold / (sold + ending), 4) : 0);

  return {
    grossSales: total(sales, 'gross_sales'),
    returningCustomerRate: ratio(sales, 'returning_customers', 'customers'),
    ordersFulfilled: total(mergeSeries(shops.map((s) => s.fulfilled)), 'orders_fulfilled'),
    orders: total(sales, 'orders'),
    totalSales: total(sales, 'total_sales'),
    breakdown: SALES_BREAKDOWN_KEYS.map((key) => ({
      key,
      value: round(shops.reduce((t, s) => t + s.breakdown[key].value, 0)),
      previous: round(shops.reduce((t, s) => t + s.breakdown[key].previous, 0)),
    })),
    averageOrderValue: ratio(sales, 'average_order_value', 'orders', 2),
    sessions: total(sessions, 'sessions'),
    conversionRate: ratio(sessions, 'sessions_that_completed_checkout', 'sessions'),
    funnel: FUNNEL_STEPS.map((step, i) => ({ step, count: sum(sessions, funnelKeys[i]!, 'cur'), previous: sum(sessions, funnelKeys[i]!, 'prev') })),
    ...(Object.fromEntries(GROUP_NAMES.map((n) => [n, mergeRows(shops.map((s) => s.groups[n]))])) as Record<GroupName, AnalyticsRow[]>),
    marketingChannels: [...marketing.values()]
      .map((m) => ({ ...m, channel: channelLabel(m.channel || 'unknown'), trafficType: m.trafficType ? trafficTypeLabel(m.trafficType) : null }))
      .sort((a, b) => b.sales - a.sales || b.sessions - a.sessions)
      .slice(0, GROUP_LIMIT),
    sellThrough: [...sell.entries()]
      .map(([label, v]) => ({ label, value: rate(v.sold, v.ending), previous: v.prevSold + v.prevEnding > 0 ? rate(v.prevSold, v.prevEnding) : null }))
      .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label, 'es'))
      .slice(0, 5),
    cohorts: buildCohorts(
      shops.map((s) => s.cohorts),
      today,
    ),
  };
}

// ---------- Resumen de la página de inicio (3 consultas en vez de las del panel completo) ----------

export type SummaryQueries = Record<'sales' | 'sessions' | 'products', string>;

export function summaryQueries(range: AnalyticsQuery['range']): SummaryQueries {
  const { since, until, granularity } = growthRangeQuery(range);
  const period = `SINCE ${since} UNTIL ${until}`;
  return {
    sales: `FROM sales SHOW total_sales, orders TIMESERIES ${granularity} ${period} COMPARE TO previous_period`,
    sessions: `FROM sessions SHOW sessions, sessions_that_completed_checkout TIMESERIES ${granularity} ${period} COMPARE TO previous_period`,
    products: groupQuery('salesByProduct', period),
  };
}

export type ShopSummary = { sales: SeriesPoint[]; sessions: SeriesPoint[]; products: AnalyticsRow[] };

export function parseShopSummary(range: AnalyticsQuery['range'], rows: Record<keyof SummaryQueries, Row[]>): ShopSummary {
  const { granularity } = growthRangeQuery(range);
  return {
    sales: readSeries(rows.sales, granularity, ['total_sales', 'orders']),
    sessions: readSeries(rows.sessions, granularity, ['sessions', 'sessions_that_completed_checkout']),
    products: readGroup('salesByProduct', rows.products),
  };
}

/** Productos más vendidos que se muestran en el inicio. */
export const SUMMARY_TOP_PRODUCTS = 5;

export function buildSummary(shops: ShopSummary[]): Pick<AnalyticsSummary, 'totalSales' | 'orders' | 'sessions' | 'conversionRate' | 'topProducts'> {
  const sales = mergeSeries(shops.map((s) => s.sales));
  const sessions = mergeSeries(shops.map((s) => s.sessions));
  return {
    totalSales: total(sales, 'total_sales'),
    orders: total(sales, 'orders'),
    sessions: total(sessions, 'sessions'),
    conversionRate: ratio(sessions, 'sessions_that_completed_checkout', 'sessions'),
    topProducts: mergeRows(
      shops.map((s) => s.products),
      SUMMARY_TOP_PRODUCTS,
    ),
  };
}
