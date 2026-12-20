import { describe, expect, it } from 'vitest';
import { entityPath, everyText, pollResultText, relativeTime } from './sync-labels';

describe('textos de sincronización', () => {
  it('resume lo que trajo la revisión', () => {
    expect(pollResultText({ products: 1, collections: 0, stock: 5, customers: 2, failed: 0 })).toBe('Se trajo: 1 producto · 5 niveles de stock · 2 clientes');
    expect(pollResultText({ products: 0, collections: 0, stock: 0, failed: 0 })).toBe('Sin cambios en Shopify');
    expect(pollResultText(null)).toBe('Sin datos');
  });

  it('frecuencia y tiempo relativo', () => {
    expect(everyText(120_000)).toBe('cada 2 minutos');
    expect(everyText(60_000)).toBe('cada minuto');
    expect(everyText(15_000)).toBe('cada 15 segundos');
    const now = Date.parse('2026-12-19T12:00:00Z');
    expect(relativeTime('2026-12-19T11:58:00Z', now)).toBe('hace 2 minutos');
    expect(relativeTime('2026-12-19T12:00:30Z', now)).toBe('dentro de 30 segundos');
  });

  it('lleva a la ficha de cada tipo (el stock, a su producto)', () => {
    expect(entityPath('/e/all', 'stock', 4)).toBe('/e/all/products/4');
    expect(entityPath('/e/all', 'collection', 4)).toBe('/e/all/products/collections/4');
    expect(entityPath('/e/lima', 'company', 7)).toBe('/e/lima/customers/companies/7');
    expect(entityPath('/e/lima', 'segment', 7)).toBe('/e/lima/customers/segments/7');
  });
});
