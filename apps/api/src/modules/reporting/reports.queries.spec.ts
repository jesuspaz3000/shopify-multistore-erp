import {
  getShopifyqlClause,
  getShopifyqlCurrency,
  getShopifyqlList,
  getShopifyqlPeriod,
  getShopifyqlVisualize,
  parseShopifyql,
  prettyShopifyql,
  setShopifyqlClauses,
  setShopifyqlCurrency,
  setShopifyqlPeriod,
  setShopifyqlVisualize,
  shopifyqlItemName,
  shopifyqlLiteral,
  splitShopifyqlList,
} from '@erp/contracts';
import { describe, expect, it } from 'vitest';
import { REPORTS } from './reports.catalog.js';
import { parseReportTable, resolveReportQuery, translateParseError } from './reports.queries.js';

describe('informes', () => {
  it('catálogo: claves únicas y el periodo solo donde se puede elegir', () => {
    expect(new Set(REPORTS.map((r) => r.key)).size).toBe(REPORTS.length);
    for (const r of REPORTS) {
      expect(r.key).toMatch(/^[a-z0-9-]+$/);
      expect(r.query.includes('{period}'), r.key).toBe((r.period ?? 'range') === 'range');
      if (r.query.includes('TIMESERIES {g}')) expect(r.query, r.key).toContain('{period}');
    }
  });

  it('pone el periodo como Shopify, la granularidad, la comparación y los totales, con formato', () => {
    const report = { query: 'FROM sessions SHOW sessions TIMESERIES {g} {period}' };
    expect(resolveReportQuery(report, 'today', false)).toBe('FROM sessions\n  SHOW sessions\n  TIMESERIES hour WITH TOTALS\n  SINCE today UNTIL today');
    expect(resolveReportQuery(report, '7d', true)).toBe(
      'FROM sessions\n  SHOW sessions\n  TIMESERIES day WITH TOTALS\n  SINCE startOfDay(-7d) UNTIL today\n  COMPARE TO previous_period',
    );
    // Sin periodo elegible: la consulta tal cual (con totales) y nunca compara.
    expect(resolveReportQuery({ query: 'FROM customers SHOW total_amount_spent GROUP BY rfm_group', period: 'none' }, '7d', true)).toBe(
      'FROM customers\n  SHOW total_amount_spent\n  GROUP BY rfm_group WITH TOTALS',
    );
    // Sin agrupar ni serie temporal no hay totales que pedir.
    expect(resolveReportQuery({ query: 'FROM sales SHOW total_sales {period}' }, '30d', false)).toBe('FROM sales\n  SHOW total_sales\n  SINCE startOfDay(-30d) UNTIL today');
  });

  it('lee el resultado: números convertidos, columnas y valores en español', () => {
    const t = parseReportTable(
      [
        { name: 'session_device_type', dataType: 'STRING', displayName: 'Session device type' },
        { name: 'sessions', dataType: 'INTEGER', displayName: 'Sessions' },
        { name: 'comparison_sessions__previous_period', dataType: 'INTEGER', displayName: 'Sessions (previous_period)' },
        { name: 'conversion_rate', dataType: 'PERCENT', displayName: 'Conversion rate' },
        { name: 'mystery_metric', dataType: 'MONEY', displayName: 'Mystery metric' },
        { name: 'sessions__totals', dataType: 'INTEGER', displayName: 'Sessions (totals)' },
        { name: 'comparison_sessions__previous_year__totals', dataType: 'INTEGER', displayName: 'Sessions (previous_year, totals)' },
        { name: 'percent_change_sessions__previous_period', dataType: 'INTEGER', displayName: 'Sessions (previous_period)' },
        { name: 'comparison_until__previous_period_to_date', dataType: 'TIMESTAMP', displayName: 'Until (previous_period_to_date)' },
      ],
      [{ session_device_type: 'desktop', sessions: '10', comparison_sessions__previous_period: '4', conversion_rate: null, mystery_metric: '12.5', sessions__totals: '10', comparison_sessions__previous_year__totals: '2', percent_change_sessions__previous_period: '150', comparison_until__previous_period_to_date: 'x' }],
    );
    expect(t.columns.map((c) => [c.label, c.role, c.base])).toEqual([
      ['Tipo de dispositivo', 'value', 'session_device_type'],
      ['Sesiones', 'value', 'sessions'],
      ['Sesiones (periodo anterior)', 'comparison', 'sessions'],
      ['Tasa de conversión', 'value', 'conversion_rate'],
      ['Mystery metric', 'value', 'mystery_metric'],
      ['Sesiones', 'total', 'sessions'],
      ['Sesiones (año anterior)', 'comparison_total', 'sessions'],
      ['Sesiones', 'percent_change', 'sessions'],
      ['Until', 'other', 'until'],
    ]);
    expect(t.rows).toEqual([['Escritorio', 10, 4, null, 12.5, 10, 2, 150, 'x']]);
  });

  it('ShopifyQL: cláusulas, formato y cambios sin tocar lo demás', () => {
    const q = "FROM sessions SHOW online_store_visitors, sessions WHERE human_or_bot_session = 'human' AND session_browser_activity IN ('detected') TIMESERIES day WITH TOTALS, PERCENT_CHANGE SINCE startOfDay(-7d) UNTIL today COMPARE TO previous_period ORDER BY day ASC LIMIT 1000 VISUALIZE sessions TYPE line ANNOTATE ALL";
    const pretty = prettyShopifyql(q);
    expect(pretty).toBe(
      [
        'FROM sessions',
        '  SHOW online_store_visitors, sessions',
        "  WHERE human_or_bot_session = 'human'",
        "    AND session_browser_activity IN ('detected')",
        '  TIMESERIES day WITH TOTALS, PERCENT_CHANGE',
        '  SINCE startOfDay(-7d) UNTIL today',
        '  COMPARE TO previous_period',
        '  ORDER BY day ASC',
        '  LIMIT 1000',
        'VISUALIZE sessions TYPE line ANNOTATE ALL',
      ].join('\n'),
    );
    expect(prettyShopifyql(pretty)).toBe(pretty);
    expect(getShopifyqlPeriod(q)).toEqual({ since: 'startOfDay(-7d)', until: 'today' });
    expect(getShopifyqlList(q, 'SHOW')).toEqual(['online_store_visitors', 'sessions']);
    expect(getShopifyqlVisualize(q)).toEqual({ metrics: ['sessions'], type: 'line', rest: 'ANNOTATE ALL' });
    // Palabras clave dentro de comillas o paréntesis no cortan la consulta; el UNTIL de COMPARE TO es de la comparación.
    const tricky = "FROM sales SHOW sum(net_sales) AS ventas WHERE product_title = 'SHOW UNTIL' SINCE 2026-12-01 UNTIL 2026-12-10 COMPARE TO 2026-11-01 UNTIL 2026-11-10";
    expect(parseShopifyql(tricky).clauses.map((c) => c.keyword)).toEqual(['FROM', 'SHOW', 'WHERE', 'SINCE', 'UNTIL', 'COMPARE TO']);
    expect(getShopifyqlClause(tricky, 'COMPARE TO')).toBe('2026-11-01 UNTIL 2026-11-10');
    expect(getShopifyqlList(tricky, 'SHOW').map(shopifyqlItemName)).toEqual(['ventas']);
    // Cambios
    expect(setShopifyqlPeriod(q, { during: 'last_month' })).toContain('  DURING last_month\n  COMPARE TO previous_period');
    expect(setShopifyqlPeriod(q, { during: 'last_month' })).not.toContain('SINCE');
    const v = setShopifyqlVisualize('FROM sales SHOW total_sales, orders TIMESERIES day', { metrics: ['orders'], type: 'bar' });
    expect(v).toBe('FROM sales\n  SHOW total_sales, orders\n  TIMESERIES day\nVISUALIZE orders TYPE bar');
    expect(setShopifyqlClauses(v, { WHERE: "sales_channel = 'Online Store'", 'GROUP BY': null })).toBe(
      "FROM sales\n  SHOW total_sales, orders\n  WHERE sales_channel = 'Online Store'\n  TIMESERIES day\nVISUALIZE orders TYPE bar",
    );
    expect(splitShopifyqlList("a = 'x AND y' AND b IN (1, 2) and c > 3", 'AND')).toEqual(["a = 'x AND y'", 'b IN (1, 2)', 'c > 3']);
    expect(shopifyqlLiteral("O'Neill")).toBe("'O\\'Neill'");
    expect(shopifyqlLiteral('12')).toBe('12');
    // Moneda: WITH CURRENCY junto a TOTALS; quitarla deja lo demás.
    const eur = setShopifyqlCurrency('FROM sales SHOW total_sales TIMESERIES day WITH TOTALS', 'eur');
    expect(eur).toBe("FROM sales\n  SHOW total_sales\n  TIMESERIES day WITH TOTALS, CURRENCY 'EUR'");
    expect(getShopifyqlCurrency(eur)).toBe('EUR');
    expect(setShopifyqlCurrency(eur, null)).toBe('FROM sales\n  SHOW total_sales\n  TIMESERIES day WITH TOTALS');
    expect(setShopifyqlCurrency('FROM sessions SHOW sessions SINCE -7d UNTIL today', 'PEN')).toBe("FROM sessions\n  SHOW sessions\n  WITH CURRENCY 'PEN'\n  SINCE -7d UNTIL today");
    expect(getShopifyqlCurrency('FROM sales SHOW total_sales')).toBeNull();
  });

  it('errores de ShopifyQL en español', () => {
    expect(translateParseError("Column Not Found: Column 'foo' not found")).toBe("No existe la columna 'foo' en ese conjunto de datos");
    expect(translateParseError('Schema Error: Invalid dataset in FROM clause - bar')).toBe("No existe el conjunto de datos 'bar' (FROM)");
    expect(translateParseError('Invalid Currency: Invalid currency: FOO')).toBe('Shopify no admite la moneda FOO');
    expect(translateParseError('Algo raro')).toBe('Algo raro');
  });
});
