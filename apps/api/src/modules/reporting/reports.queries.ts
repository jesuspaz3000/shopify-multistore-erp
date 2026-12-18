// Informes: consulta final de un informe (con el periodo elegido) y lectura del resultado de ShopifyQL.
import {
  type GrowthRange,
  REPORT_NUMERIC_TYPES,
  type ReportColumn,
  reportColumnLabel,
  type ReportResult,
  reportValueLabel,
  SHOPIFYQL_PERIOD_PRESETS,
  withShopifyqlTotals,
} from '@erp/contracts';
import type { CatalogReport } from './reports.catalog.js';

/**
 * La consulta lista para ejecutar y mostrar en el editor: el periodo como en Shopify ("Últimos 7 días" =
 * SINCE startOfDay(-7d) UNTIL today), la granularidad, COMPARE TO si se pidió, WITH TOTALS para la fila de totales y con formato.
 */
export function resolveReportQuery(report: Pick<CatalogReport, 'query' | 'period'>, range: GrowthRange, compare: boolean): string {
  if ((report.period ?? 'range') !== 'range') return withShopifyqlTotals(report.query);
  const preset = SHOPIFYQL_PERIOD_PRESETS.find((p) => p.key === range)!;
  const period = `SINCE ${preset.since} UNTIL ${preset.until}${compare ? ' COMPARE TO previous_period' : ''}`;
  const granularity = range === 'today' || range === 'yesterday' ? 'hour' : 'day';
  return withShopifyqlTotals(report.query.replaceAll('{period}', period).replaceAll('{g}', granularity));
}

type RawColumn = { name: string; dataType: string; displayName: string };
const NUMERIC = new Set<string>(REPORT_NUMERIC_TYPES);

/** Columnas con su nombre en español y filas en el mismo orden, con los números convertidos. */
export function parseReportTable(columns: RawColumn[], rows: Record<string, unknown>[]): Pick<ReportResult, 'columns' | 'rows'> {
  const cols: ReportColumn[] = columns.map((c) => ({ name: c.name, type: c.dataType, ...reportColumnLabel(c.name, c.displayName) }));
  return {
    columns: cols,
    rows: rows.map((r) =>
      cols.map((c) => {
        const v = r[c.name];
        if (v === null || v === undefined || v === '') return null;
        if (NUMERIC.has(c.type)) {
          const n = Number(v);
          return Number.isFinite(n) ? n : null;
        }
        if (typeof v === 'boolean') return v;
        const text = typeof v === 'string' ? v : typeof v === 'number' ? String(v) : JSON.stringify(v);
        return c.type === 'STRING' ? reportValueLabel(c.name, text) : text;
      }),
    ),
  };
}

/** Mensajes de error de ShopifyQL en español (lo que no reconocemos queda como lo dice Shopify). */
export function translateParseError(message: string): string {
  return message
    .replace(/^Column Not Found: Column '([^']+)' not found$/, "No existe la columna '$1' en ese conjunto de datos")
    .replace(/^Schema Error: Invalid dataset in FROM clause - (.+)$/, "No existe el conjunto de datos '$1' (FROM)")
    .replace(/^Feature not supported: Could not find valid function (.+)$/, 'La función $1 no existe en ShopifyQL')
    .replace(/^Invalid Currency: Invalid currency: (.+)$/, 'Shopify no admite la moneda $1')
    .replace(/^Syntax Error: /, 'Error de sintaxis: ');
}
