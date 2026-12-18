// Qué es cada columna del resultado (tiempo, dimensión, métrica), su comparación y sus totales: lo usan el gráfico y la tabla.
import { getShopifyqlList, type ReportColumn, type ReportColumnRole, type ReportResult, shopifyqlItemName } from '@erp/contracts';
import { isNumericColumn, isTimeColumn } from './report-format';

export type ModelColumn = { c: ReportColumn; i: number };
type Cell = ReportResult['rows'][number][number];
const num = (v: Cell | undefined) => (typeof v === 'number' ? v : null);

export function reportModel(result: Pick<ReportResult, 'columns' | 'rows' | 'query'>) {
  const { columns, rows } = result;
  const shown = new Set(getShopifyqlList(result.query, 'SHOW').map(shopifyqlItemName));
  const values = columns.map((c, i) => ({ c, i })).filter((x) => x.c.role === 'value');
  const time = values.find((x) => isTimeColumn(x.c)) ?? null;
  // Métricas: las de SHOW (si la consulta se pudo leer); si no, las columnas numéricas.
  const metrics = values.filter((x) => x !== time && isNumericColumn(x.c) && (shown.size ? shown.has(x.c.name) : true));
  const dims = values.filter((x) => x !== time && !metrics.includes(x));
  const index = (role: ReportColumnRole, base: string) => columns.findIndex((c) => c.role === role && c.base === base);
  const first = rows[0];
  // Sin agrupar ni serie temporal, la única fila ya es el total.
  const single = !time && !dims.length && rows.length === 1;

  const total = (base: string): number | null => {
    const i = index('total', base);
    if (i >= 0) return num(first?.[i]);
    return single ? num(first?.[index('value', base)]) : null;
  };
  const comparisonTotal = (base: string): number | null => {
    const i = index('comparison_total', base);
    if (i >= 0) return num(first?.[i]);
    return single ? num(first?.[index('comparison', base)]) : null;
  };

  return {
    time,
    metrics,
    dims,
    /** Columna del periodo de comparación de una columna (o -1). */
    comparisonOf: (base: string) => index('comparison', base),
    hasComparison: columns.some((c) => c.role === 'comparison'),
    hasTotals: columns.some((c) => c.role === 'total') || single,
    total,
    comparisonTotal,
    /** Variación frente a la comparación (0,25 = +25 %); null si no se puede calcular. */
    change: (base: string): number | null => {
      const [t, p] = [total(base), comparisonTotal(base)];
      return t === null || p === null || p === 0 ? null : (t - p) / Math.abs(p);
    },
  };
}

export type ReportModel = ReturnType<typeof reportModel>;
