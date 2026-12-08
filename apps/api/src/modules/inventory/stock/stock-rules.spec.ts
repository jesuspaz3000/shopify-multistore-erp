import { describe, expect, it } from 'vitest';
import { publishedDelta, publishedQuantity, shopifyReason } from './stock-rules.js';

const rule = (mode: 'MIRROR' | 'PERCENTAGE' | 'BUFFER' | 'MANUAL' | 'NONE', percentage: number | null = null, buffer: number | null = null) => ({
  mode,
  percentage,
  buffer,
});

describe('reglas de stock por tienda', () => {
  it('cuánto se publica', () => {
    expect(publishedQuantity(rule('MIRROR'), 10)).toBe(10);
    expect(publishedQuantity(rule('PERCENTAGE', 50), 9)).toBe(4); // hacia abajo: nunca más de lo que hay
    expect(publishedQuantity(rule('BUFFER', null, 3), 10)).toBe(7);
    expect(publishedQuantity(rule('BUFFER', null, 3), 2)).toBe(0);
    expect(publishedQuantity(rule('MIRROR'), -4)).toBe(0);
    expect(publishedQuantity(rule('MANUAL'), 10)).toBeNull();
    expect(publishedQuantity(rule('NONE'), 10)).toBeNull();
  });

  it('diferencia a enviar (no el total, para no pisar ventas de Shopify)', () => {
    expect(publishedDelta(rule('MIRROR'), 10, 15)).toBe(5);
    expect(publishedDelta(rule('MIRROR'), 10, 7)).toBe(-3);
    expect(publishedDelta(rule('PERCENTAGE', 50), 10, 11)).toBe(0); // 5 -> 5: nada que enviar
    expect(publishedDelta(rule('BUFFER', null, 5), 3, 8)).toBe(3); // 0 -> 3
    expect(publishedDelta(rule('NONE'), 1, 9)).toBeNull();
  });

  it('motivos de Shopify', () => {
    expect(shopifyReason('initial')).toBe('correction');
    expect(shopifyReason('received')).toBe('received');
  });
});
