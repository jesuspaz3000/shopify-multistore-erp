import { describe, expect, it } from 'vitest';
import { change, money, periodLabel, pointLabel } from './growth-format';

describe('formatos de Crecimiento', () => {
  it('montos con su moneda y variación contra el periodo anterior', () => {
    expect(money(0, 'USD')).toMatch(/0,00/);
    expect(money(1234.5, null)).toMatch(/1\.?234,50/);
    expect(change(150, 100)).toBe(0.5);
    expect(change(5, 0)).toBeNull();
  });

  it('etiquetas de día, hora (en la zona de la tienda) y periodo', () => {
    expect(pointLabel('2026-12-07', 'day', null)).toBe('7 dic');
    expect(pointLabel('2026-12-17T18:00:00Z', 'hour', 'America/New_York')).toBe('13:00');
    expect(periodLabel('2026-11-17', '2026-12-17')).toBe('17 nov – 17 dic 2026');
    expect(periodLabel('2026-12-17T05:00:00Z', '2026-12-17T23:00:00Z')).toBe('17 dic 2026');
  });
});
