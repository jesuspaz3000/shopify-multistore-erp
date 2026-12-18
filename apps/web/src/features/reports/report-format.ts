// Informes: formato de cada celda según el tipo de columna de ShopifyQL, y exportación a CSV.
import { REPORT_NUMERIC_TYPES, REPORT_TIME_TYPES, type ReportColumn, type ReportResult } from '@erp/contracts';
import { money, percent } from '@/features/growth/growth-format';

type Cell = ReportResult['rows'][number][number];

export const isTimeColumn = (c: ReportColumn) => (REPORT_TIME_TYPES as readonly string[]).includes(c.type);
export const isNumericColumn = (c: ReportColumn) => (REPORT_NUMERIC_TYPES as readonly string[]).includes(c.type);

const dateOnly = (v: string) => new Date(`${v.slice(0, 10)}T00:00:00Z`);
const fmt = (d: Date, o: Intl.DateTimeFormatOptions, timeZone = 'UTC') =>
  new Intl.DateTimeFormat('es', { ...o, timeZone }).format(d).replace(/\./g, '').replace(/ de /g, ' ');

/** Fechas: "17 dic 2026", "17 dic, 13:00" (por hora, en la zona de la tienda), "dic 2026" (por mes)… */
export function formatTime(value: string, type: string, timezone: string | null): string {
  switch (type) {
    case 'HOUR_TIMESTAMP':
    case 'MINUTE_TIMESTAMP':
      return fmt(new Date(value), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }, timezone ?? 'UTC');
    case 'WEEK_TIMESTAMP':
      return `Semana del ${fmt(dateOnly(value), { day: 'numeric', month: 'short', year: 'numeric' })}`;
    case 'MONTH_TIMESTAMP':
      return fmt(dateOnly(value), { month: 'short', year: 'numeric' });
    case 'QUARTER_TIMESTAMP':
      return `T${Math.floor(dateOnly(value).getUTCMonth() / 3) + 1} ${value.slice(0, 4)}`;
    case 'YEAR_TIMESTAMP':
      return value.slice(0, 4);
    default:
      return fmt(dateOnly(value), { day: 'numeric', month: 'short', year: 'numeric' });
  }
}

/** Texto de una celda para la tabla. */
export function formatCell(value: Cell, column: ReportColumn, currency: string, timezone: string | null): string {
  if (value === null) return '—';
  if (typeof value === 'boolean') return value ? 'Sí' : 'No';
  if (typeof value === 'number') {
    switch (column.type) {
      case 'MONEY':
        return money(value, currency);
      case 'PERCENT':
        return percent(value);
      case 'DAY_DURATION':
        return `${value.toLocaleString('es', { maximumFractionDigits: 1 })} ${value === 1 ? 'día' : 'días'}`;
      default:
        return value.toLocaleString('es', { maximumFractionDigits: 2 });
    }
  }
  if (isTimeColumn(column) || column.type === 'DATE' || column.type === 'DATE_TIME') {
    return /^\d{4}-\d{2}-\d{2}/.test(value) ? formatTime(value, column.type, timezone) : value;
  }
  return value;
}

/** Etiquetas de los ejes, cortas: "1,5 mil US$", "25 %", "1,2 mil". */
export function formatAxis(value: number, type: string, currency: string): string {
  if (type === 'PERCENT') return percent(value);
  return new Intl.NumberFormat('es', { notation: 'compact', maximumFractionDigits: 1, ...(type === 'MONEY' ? { style: 'currency', currency } : {}) }).format(value);
}

const csvCell = (v: Cell) => {
  if (v === null) return '';
  const s = typeof v === 'boolean' ? (v ? 'Sí' : 'No') : String(v);
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/**
 * CSV con encabezados en español y los valores sin formato (números con punto decimal), listo para Excel o Sheets.
 * Solo los datos y su comparación (los totales y la variación de Shopify son columnas auxiliares).
 */
export function toCsv(result: Pick<ReportResult, 'columns' | 'rows'>): string {
  const keep = result.columns.map((c, i) => ({ c, i })).filter(({ c }) => c.role === 'value' || c.role === 'comparison');
  const lines = [keep.map(({ c }) => csvCell(c.label)).join(','), ...result.rows.map((r) => keep.map(({ i }) => csvCell(r[i] ?? null)).join(','))];
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

/** "Ventas totales por producto 2026-12-18.csv" (sin caracteres que los sistemas de archivos rechazan). */
export function csvFileName(name: string, at: string): string {
  return `${name.replace(/[\\/:*?"<>|]/g, '').trim() || 'Informe'} ${at.slice(0, 10)}.csv`;
}
