import type { ReportColumn } from '@erp/contracts';
import { describe, expect, it } from 'vitest';
import { csvFileName, formatAxis, formatCell, toCsv } from './report-format';

const col = (type: string, name = 'x', role: ReportColumn['role'] = 'value'): ReportColumn => ({ name, label: name, type, role, base: name });

describe('formato de informes', () => {
  it('celdas según el tipo de columna', () => {
    expect(formatCell(null, col('MONEY'), 'USD', null)).toBe('—');
    expect(formatCell(1234.5, col('MONEY'), 'USD', null)).toBe(new Intl.NumberFormat('es', { style: 'currency', currency: 'USD', currencyDisplay: 'symbol' }).format(1234.5));
    expect(formatCell(0.25, col('PERCENT'), 'USD', null)).toBe(new Intl.NumberFormat('es', { style: 'percent', maximumFractionDigits: 1 }).format(0.25));
    expect(formatCell(1, col('DAY_DURATION'), 'USD', null)).toBe('1 día');
    expect(formatCell(12.5, col('DAY_DURATION'), 'USD', null)).toBe('12,5 días');
    expect(formatCell(true, col('BOOLEAN'), 'USD', null)).toBe('Sí');
    expect(formatCell('2026-12-17', col('DAY_TIMESTAMP'), 'USD', null)).toBe('17 dic 2026');
    expect(formatCell('2026-12-01', col('MONTH_TIMESTAMP'), 'USD', null)).toBe('dic 2026');
    // Por hora: en la zona de la tienda (05:00Z = medianoche en Nueva York).
    expect(formatCell('2026-12-17T05:00:00Z', col('HOUR_TIMESTAMP'), 'USD', 'America/New_York')).toBe('17 dic, 00:00');
    expect(formatCell('Escritorio', col('STRING'), 'USD', null)).toBe('Escritorio');
  });

  it('ejes cortos', () => {
    expect(formatAxis(1500, 'MONEY', 'USD')).toBe(new Intl.NumberFormat('es', { notation: 'compact', maximumFractionDigits: 1, style: 'currency', currency: 'USD' }).format(1500));
    expect(formatAxis(0.5, 'PERCENT', 'USD')).toBe(new Intl.NumberFormat('es', { style: 'percent', maximumFractionDigits: 1 }).format(0.5));
  });

  it('CSV con encabezados, comillas y BOM para Excel', () => {
    // La columna de totales (auxiliar) no se exporta.
    const csv = toCsv({ columns: [col('STRING', 'Producto'), col('MONEY', 'Ventas'), col('MONEY', 'Total', 'total')], rows: [['Tabla "Pro", azul', 10.5, 10.5], [null, 0, 10.5]] });
    expect(csv).toBe('\uFEFFProducto,Ventas\r\n"Tabla ""Pro"", azul",10.5\r\n,0\r\n');
    expect(csvFileName('Ventas: por producto/variante', '2026-12-18T10:00:00Z')).toBe('Ventas por productovariante 2026-12-18.csv');
  });
});
