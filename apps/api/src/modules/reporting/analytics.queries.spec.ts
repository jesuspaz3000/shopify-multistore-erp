import { describe, expect, it } from 'vitest';
import { analyticsQueries, type AnalyticsQueries, buildDashboard, buildSummary, cohortMonths, parseShopAnalytics, parseShopSummary, type Row, summaryQueries } from './analytics.queries.js';

const empty = () => Object.fromEntries(Object.keys(analyticsQueries('today')).map((k) => [k, []])) as unknown as Record<keyof AnalyticsQueries, Row[]>;

/** Una tienda con un día de datos (los valores llegan como texto, como en Shopify). */
function shop(scale: number) {
  const rows = empty();
  rows.sales = [
    {
      day: '2026-12-16',
      comparison_day__previous_period: '2026-12-15',
      gross_sales: String(100 * scale),
      total_sales: String(90 * scale),
      orders: String(2 * scale),
      customers: String(2 * scale),
      returning_customers: String(scale),
      average_order_value: '45',
      comparison_gross_sales__previous_period: '10',
      comparison_orders__previous_period: '1',
      comparison_average_order_value__previous_period: '10',
    },
  ];
  rows.sessions = [{ day: '2026-12-16', sessions: String(10 * scale), sessions_that_completed_checkout: String(scale), comparison_sessions__previous_period: '4' }];
  rows.breakdown = [{ gross_sales: String(100 * scale), discounts: '-5', total_sales: String(90 * scale), comparison_total_sales__previous_period: '7' }];
  rows.sessionsByDevice = [{ session_device_type: 'desktop', sessions: String(10 * scale) }];
  rows.sessionsByLocation = [{ session_country: 'Peru', session_region: 'Arequipa', session_city: 'Camaná', sessions: '1' }];
  rows.sessionsByReferrer = [{ referrer_source: 'unknown', referrer_name: 'shopify', session_city: 'Camaná', sessions: '1' }];
  rows.marketingSessions = [{ referring_channel: 'direct', traffic_type: 'direct', sessions: '9' }];
  rows.marketingSales = [{ referring_channel: 'direct', total_sales: '20' }, { referring_channel: 'email', total_sales: '5' }];
  rows.sellThrough = [
    { product_title: 'Tabla', product_variant_title: 'Default Title', inventory_units_sold: '1', ending_inventory_units: '3' },
    { product_title: 'Cera', product_variant_title: 'Default Title', inventory_units_sold: '0', ending_inventory_units: '5' },
  ];
  rows.cohorts = [
    { customer_cohort_month: '2026-10-01', months_since_first_purchase: '0', customers: '4' },
    { customer_cohort_month: '2026-10-01', months_since_first_purchase: '1', customers: '1' },
  ];
  return parseShopAnalytics('7d', rows);
}

describe('panel de Informes y estadísticas', () => {
  it('consultas: serie comparada con el periodo anterior y tarjetas agrupadas', () => {
    const q = analyticsQueries('today');
    expect(q.sales).toBe(
      'FROM sales SHOW gross_sales, total_sales, orders, customers, returning_customers, average_order_value TIMESERIES hour SINCE today UNTIL today COMPARE TO previous_period',
    );
    expect(q.sessionsBySocialSource).toBe(
      "FROM sessions SHOW sessions GROUP BY referrer_name WHERE referring_medium = 'Social' SINCE today UNTIL today ORDER BY sessions DESC LIMIT 10",
    );
    expect(analyticsQueries('30d').fulfilled).toContain('FROM fulfillments SHOW orders_fulfilled TIMESERIES day SINCE -30d UNTIL today');
  });

  it('una tienda: totales, tasas, embudo, etiquetas en español y cohortes', () => {
    const d = buildDashboard([shop(1)], '2026-12-17');
    expect(d.grossSales).toMatchObject({ value: 100, previous: 10, series: [{ at: '2026-12-16', previousAt: '2026-12-15', value: 100, previousValue: 10 }] });
    expect(d.returningCustomerRate.value).toBe(0.5);
    expect(d.returningCustomerRate.previous).toBeNull(); // sin clientes antes
    expect(d.averageOrderValue).toMatchObject({ value: 45, previous: 10 });
    expect(d.conversionRate.value).toBe(0.1);
    expect(d.funnel.map((f) => f.count)).toEqual([10, 0, 0, 1]);
    expect(d.breakdown.find((b) => b.key === 'discounts')).toEqual({ key: 'discounts', value: -5, previous: 0 });
    expect(d.sessionsByDevice).toEqual([{ label: 'Escritorio', value: 10 }]);
    expect(d.sessionsByLocation).toEqual([{ label: 'Peru · Arequipa · Camaná', value: 1 }]);
    expect(d.sessionsByReferrer).toEqual([{ label: 'Desconocido · shopify · Camaná', value: 1 }]);
    expect(d.marketingChannels).toEqual([
      { channel: 'Directo', trafficType: 'Directo', sales: 20, sessions: 9 },
      { channel: 'Correo electrónico', trafficType: null, sales: 5, sessions: 0 },
    ]);
    expect(d.sellThrough[0]).toEqual({ label: 'Tabla · Default Title', value: 0.25, previous: null });
    expect(d.cohorts).toHaveLength(12);
    expect(d.cohorts.find((c) => c.month === '2026-10')).toEqual({ month: '2026-10', customers: 4, retention: [1, 0.25] });
    expect(d.cohorts.at(-1)).toEqual({ month: '2026-11', customers: 0, retention: [0] });
  });

  it('varias tiendas se suman (las tasas se recalculan, no se suman)', () => {
    const d = buildDashboard([shop(1), shop(3)], '2026-12-17');
    expect(d.grossSales.value).toBe(400);
    expect(d.orders.value).toBe(8);
    expect(d.returningCustomerRate.value).toBe(0.5);
    // Valor medio ponderado por pedidos: (45·2 + 45·6) / 8.
    expect(d.averageOrderValue.value).toBe(45);
    expect(d.sessions).toMatchObject({ value: 40, previous: 8 });
    expect(d.sessionsByDevice).toEqual([{ label: 'Escritorio', value: 40 }]);
    expect(d.cohorts.find((c) => c.month === '2026-10')).toEqual({ month: '2026-10', customers: 8, retention: [1, 0.25] });
  });

  it('meses de cohortes: los 12 anteriores al actual', () => {
    expect(cohortMonths('2026-12-17')).toEqual(['2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']);
    expect(cohortMonths('2027-01-05')[11]).toBe('2026-12');
  });
});

describe('resumen del inicio', () => {
  it('pide 3 consultas del periodo comparado con el anterior', () => {
    const q = summaryQueries('7d');
    expect(q.sales).toBe('FROM sales SHOW total_sales, orders TIMESERIES day SINCE -7d UNTIL today COMPARE TO previous_period');
    expect(q.sessions).toBe('FROM sessions SHOW sessions, sessions_that_completed_checkout TIMESERIES day SINCE -7d UNTIL today COMPARE TO previous_period');
    expect(q.products).toContain('FROM sales SHOW total_sales GROUP BY product_title SINCE -7d UNTIL today');
  });

  it('suma tiendas: ventas, pedidos, conversión y los 5 productos que más vendieron', () => {
    const shop = (sales: string, orders: string, sessions: string, done: string, products: [string, string][]) =>
      parseShopSummary('7d', {
        sales: [{ day: '2026-12-18', comparison_day__previous_period: '2026-12-11', total_sales: sales, orders, comparison_total_sales__previous_period: '10', comparison_orders__previous_period: '1' }],
        sessions: [{ day: '2026-12-18', comparison_day__previous_period: '2026-12-11', sessions, sessions_that_completed_checkout: done }],
        products: products.map(([product_title, total_sales]) => ({ product_title, total_sales })),
      });
    const r = buildSummary([
      shop('30', '2', '40', '2', [['Tabla', '20'], ['Cera', '10']]),
      shop('20', '1', '10', '1', [['Tabla', '5'], ['A', '1'], ['B', '1'], ['C', '1'], ['D', '1']]),
    ]);
    expect(r.totalSales).toMatchObject({ value: 50, previous: 20 });
    expect(r.orders).toMatchObject({ value: 3, previous: 2 });
    expect(r.sessions.value).toBe(50);
    expect(r.conversionRate).toMatchObject({ value: 0.06, previous: null });
    expect(r.topProducts.map((p) => p.label)).toEqual(['Tabla', 'Cera', 'A', 'B', 'C']);
    expect(r.topProducts[0]).toEqual({ label: 'Tabla', value: 25 });
  });
});
