import { describe, expect, it } from 'vitest';
import { growthQueries, mergeShopGrowth, parseShopGrowth, rowsOf, sortByWeight } from './growth.queries.js';

// Filas con la forma real de shopifyqlQuery (probada contra una tienda): valores como texto y columnas comparison_*.
const series = [
  {
    day: '2026-12-16',
    campaign_last_non_direct_click_total_sales: '10.5',
    campaign_last_non_direct_click_order_count: '1',
    comparison_day__previous_period: '2026-12-08',
    comparison_campaign_last_non_direct_click_total_sales__previous_period: '4',
    comparison_campaign_last_non_direct_click_order_count__previous_period: '2',
  },
  {
    day: '2026-12-17',
    campaign_last_non_direct_click_total_sales: '0',
    campaign_last_non_direct_click_order_count: '0',
    comparison_day__previous_period: '2026-12-09',
    comparison_campaign_last_non_direct_click_total_sales__previous_period: null,
    comparison_campaign_last_non_direct_click_order_count__previous_period: '0',
  },
];

describe('consultas de Crecimiento (ShopifyQL)', () => {
  it('arma el periodo y el modelo de atribución en las consultas', () => {
    const q = growthQueries('30d', 'first_click');
    expect(q.series).toBe(
      'FROM campaign_sales SHOW campaign_first_click_total_sales, campaign_first_click_order_count TIMESERIES day SINCE -30d UNTIL today COMPARE TO previous_period',
    );
    expect(q.trafficSessions).toBe('FROM sessions SHOW sessions GROUP BY traffic_type SINCE -30d UNTIL today COMPARE TO previous_period');
    expect(growthQueries('today', 'linear').series).toContain('TIMESERIES hour SINCE today UNTIL today');
  });

  it('lee las filas: texto a número, nulos como 0, y tablas vacías (sin datos) como 0', () => {
    const data = parseShopGrowth('7d', 'last_non_direct_click', {
      series,
      trafficSessions: [{ traffic_type: 'direct', sessions: '6', comparison_sessions__previous_period: '2' }],
      trafficSales: [],
      channelSessions: [{ referring_channel: 'direct', sessions: '6' }],
      channelSales: [{ referring_channel: 'Search', campaign_last_non_direct_click_total_sales: '10.5', campaign_last_non_direct_click_order_count: '1' }],
    });
    expect(data.series).toEqual([
      { at: '2026-12-16', previousAt: '2026-12-08', sales: 10.5, previousSales: 4, orders: 1 },
      { at: '2026-12-17', previousAt: '2026-12-09', sales: 0, previousSales: 0, orders: 0 },
    ]);
    expect(data.previousOrders).toBe(2);
    expect(data.traffic).toEqual([{ type: 'direct', sessions: 6, previousSessions: 2, sales: 0, orders: 0 }]);
    expect(data.channels).toEqual([
      { channel: 'direct', sessions: 6, sales: 0, orders: 0 },
      { channel: 'search', sessions: 0, sales: 10.5, orders: 1 },
    ]);
  });

  it('un error de sintaxis de ShopifyQL se lanza; una respuesta sin tabla es vacía', () => {
    expect(() => rowsOf({ shopifyqlQuery: { tableData: null, parseErrors: ['Column Not Found'] } })).toThrow('ShopifyQL: Column Not Found');
    expect(rowsOf({ shopifyqlQuery: { tableData: { columns: [], rows: [] }, parseErrors: [] } })).toEqual([]);
  });

  it('suma tiendas: series por posición y tráfico/canales por clave', () => {
    const a = parseShopGrowth('7d', 'last_non_direct_click', { series, trafficSessions: [{ traffic_type: 'direct', sessions: '6' }], trafficSales: [], channelSessions: [], channelSales: [] });
    const b = parseShopGrowth('7d', 'last_non_direct_click', {
      series: [{ ...series[0]!, campaign_last_non_direct_click_total_sales: '0.25' }],
      trafficSessions: [{ traffic_type: 'direct', sessions: '1' }, { traffic_type: 'paid', sessions: '9' }],
      trafficSales: [],
      channelSessions: [],
      channelSales: [],
    });
    const merged = mergeShopGrowth([a, b]);
    expect(merged.series.map((p) => p.sales)).toEqual([10.75, 0]);
    expect(merged.previousOrders).toBe(4);
    expect(sortByWeight(merged.traffic).map((t) => [t.type, t.sessions])).toEqual([
      ['paid', 9],
      ['direct', 7],
    ]);
  });
});
