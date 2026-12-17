// Consultas ShopifyQL de Crecimiento y cómo leer sus filas (funciones puras, sin Nest).
import {
  type AttributionModel,
  type GrowthChannel,
  type GrowthPoint,
  type GrowthRange,
  growthRangeQuery,
  type GrowthTraffic,
} from '@erp/contracts';

/** Respuesta de shopifyqlQuery (los valores de las filas llegan como texto). */
export type ShopifyqlResponse = {
  shopifyqlQuery: {
    tableData: { columns: { name: string; dataType: string }[]; rows: Record<string, string | null>[] } | null;
    parseErrors: string[];
  } | null;
};

export const SHOPIFYQL_QUERY = `#graphql
  query GrowthShopifyql($query: String!) {
    shopifyqlQuery(query: $query) {
      tableData {
        columns {
          name
          dataType
        }
        rows
      }
      parseErrors
    }
  }
`;

/** Lo que se lee de una tienda en un periodo y modelo de atribución. */
export type ShopGrowth = {
  series: GrowthPoint[];
  previousOrders: number;
  traffic: GrowthTraffic[];
  channels: GrowthChannel[];
};

export type GrowthQueries = Record<'series' | 'trafficSessions' | 'trafficSales' | 'channelSessions' | 'channelSales', string>;

/**
 * Las 5 consultas de la página: ventas atribuidas por día (u hora) contra el periodo anterior, sesiones y ventas
 * por tipo de tráfico, y sesiones y ventas por canal. Las ventas atribuidas salen de campaign_sales (atribución de
 * marketing de Shopify) con el modelo elegido; las sesiones, de sessions.
 */
export function growthQueries(range: GrowthRange, model: AttributionModel): GrowthQueries {
  const { since, until, granularity } = growthRangeQuery(range);
  const period = `SINCE ${since} UNTIL ${until}`;
  const m = `campaign_${model}`;
  const sales = `${m}_total_sales, ${m}_order_count`;
  return {
    series: `FROM campaign_sales SHOW ${sales} TIMESERIES ${granularity} ${period} COMPARE TO previous_period`,
    trafficSessions: `FROM sessions SHOW sessions GROUP BY traffic_type ${period} COMPARE TO previous_period`,
    trafficSales: `FROM campaign_sales SHOW ${sales} GROUP BY traffic_type ${period}`,
    channelSessions: `FROM sessions SHOW sessions GROUP BY referring_channel ${period}`,
    channelSales: `FROM campaign_sales SHOW ${sales} GROUP BY referring_channel ${period}`,
  };
}

const num = (value: string | null | undefined): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

/** Las filas de una respuesta; un error de sintaxis de ShopifyQL se lanza (no debería pasar: las consultas son fijas). */
export function rowsOf(response: ShopifyqlResponse): Record<string, string | null>[] {
  const result = response.shopifyqlQuery;
  if (!result) return [];
  if (result.parseErrors.length) throw new Error(`ShopifyQL: ${result.parseErrors[0]}`);
  return result.tableData?.rows ?? [];
}

type Rows = Record<string, string | null>[];

/** Lee las 5 respuestas de una tienda. Sin datos en el periodo, Shopify devuelve tablas vacías: cuentan como 0. */
export function parseShopGrowth(range: GrowthRange, model: AttributionModel, rows: Record<keyof GrowthQueries, Rows>): ShopGrowth {
  const { granularity } = growthRangeQuery(range);
  const m = `campaign_${model}`;
  const salesCol = `${m}_total_sales`;
  const ordersCol = `${m}_order_count`;
  const prev = (col: string) => `comparison_${col}__previous_period`;

  const series = rows.series.map((r) => ({
    at: r[granularity] ?? '',
    previousAt: r[prev(granularity)] ?? null,
    sales: num(r[salesCol]),
    previousSales: num(r[prev(salesCol)]),
    orders: num(r[ordersCol]),
  }));
  const previousOrders = rows.series.reduce((sum, r) => sum + num(r[prev(ordersCol)]), 0);

  const traffic = new Map<string, GrowthTraffic>();
  const trafficOf = (type: string) => {
    const key = (type || 'unknown').toLowerCase();
    let t = traffic.get(key);
    if (!t) traffic.set(key, (t = { type: key, sessions: 0, previousSessions: 0, sales: 0, orders: 0 }));
    return t;
  };
  for (const r of rows.trafficSessions) {
    const t = trafficOf(r.traffic_type ?? '');
    t.sessions += num(r.sessions);
    t.previousSessions += num(r[prev('sessions')]);
  }
  for (const r of rows.trafficSales) {
    const t = trafficOf(r.traffic_type ?? '');
    t.sales += num(r[salesCol]);
    t.orders += num(r[ordersCol]);
  }

  const channels = new Map<string, GrowthChannel>();
  const channelOf = (name: string) => {
    const key = (name || 'unknown').toLowerCase();
    let c = channels.get(key);
    if (!c) channels.set(key, (c = { channel: key, sessions: 0, sales: 0, orders: 0 }));
    return c;
  };
  for (const r of rows.channelSessions) channelOf(r.referring_channel ?? '').sessions += num(r.sessions);
  for (const r of rows.channelSales) {
    const c = channelOf(r.referring_channel ?? '');
    c.sales += num(r[salesCol]);
    c.orders += num(r[ordersCol]);
  }

  return { series, previousOrders, traffic: [...traffic.values()], channels: [...channels.values()] };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Suma varias tiendas (misma moneda). Las series se alinean por posición: mismo periodo, misma cantidad de puntos. */
export function mergeShopGrowth(parts: ShopGrowth[]): ShopGrowth {
  if (parts.length === 1) return parts[0]!;
  const longest = parts.reduce((a, b) => (b.series.length > a.series.length ? b : a), { series: [] } as Pick<ShopGrowth, 'series'>);
  const series = longest.series.map((point, i) => {
    const same = parts.map((p) => p.series[i]).filter((x): x is GrowthPoint => !!x);
    return {
      at: point.at,
      previousAt: point.previousAt,
      sales: round2(same.reduce((s, x) => s + x.sales, 0)),
      previousSales: round2(same.reduce((s, x) => s + x.previousSales, 0)),
      orders: same.reduce((s, x) => s + x.orders, 0),
    };
  });
  const traffic = new Map<string, GrowthTraffic>();
  const channels = new Map<string, GrowthChannel>();
  for (const p of parts) {
    for (const t of p.traffic) {
      const acc = traffic.get(t.type) ?? { type: t.type, sessions: 0, previousSessions: 0, sales: 0, orders: 0 };
      traffic.set(t.type, { ...acc, sessions: acc.sessions + t.sessions, previousSessions: acc.previousSessions + t.previousSessions, sales: round2(acc.sales + t.sales), orders: acc.orders + t.orders });
    }
    for (const c of p.channels) {
      const acc = channels.get(c.channel) ?? { channel: c.channel, sessions: 0, sales: 0, orders: 0 };
      channels.set(c.channel, { ...acc, sessions: acc.sessions + c.sessions, sales: round2(acc.sales + c.sales), orders: acc.orders + c.orders });
    }
  }
  return {
    series,
    previousOrders: parts.reduce((s, p) => s + p.previousOrders, 0),
    traffic: [...traffic.values()],
    channels: [...channels.values()],
  };
}

/** Más sesiones primero; a igualdad, más ventas. */
export function sortByWeight<T extends { sessions: number; sales: number }>(list: T[]): T[] {
  return [...list].sort((a, b) => b.sessions - a.sessions || b.sales - a.sales);
}
