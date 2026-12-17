import { discountInputSchema } from '@erp/contracts';
import { describe, expect, it } from 'vitest';
import { draftFrom, newDraft, offsetLabel, randomCode, toInput, validate, zonedParts, zonedToIso } from './discount-form-state';
import { discountDetails } from './discount-summary';

const NY = 'America/New_York';

describe('fechas en la zona de la tienda', () => {
  it('convierte ida y vuelta, también con horario de verano', () => {
    expect(zonedToIso('2026-12-17', '15:20', NY)).toBe('2026-12-17T20:20:00.000Z');
    expect(zonedToIso('2026-07-01', '09:00', NY)).toBe('2026-07-01T13:00:00.000Z');
    expect(zonedParts('2026-12-17T20:20:00.000Z', NY)).toEqual({ date: '2026-12-17', time: '15:20' });
    expect(zonedToIso('2026-12-17', '', NY)).toBeNull();
    expect(offsetLabel(NY, Date.parse('2026-12-17T12:00:00Z'))).toBe('GMT-5');
    expect(offsetLabel('Asia/Kolkata')).toBe('GMT+5:30');
  });
});

describe('borrador del formulario', () => {
  it('un descuento nuevo sin completar marca los campos que faltan', () => {
    const d = newDraft('PRODUCT', NY, Date.parse('2026-12-17T20:20:00Z'));
    expect(d).toMatchObject({ method: 'CODE', startDate: '2026-12-17', startTime: '15:20', eligibility: 'ALL', minimumKind: 'NONE' });
    const errors = validate(d, NY);
    expect(Object.keys(errors)).toEqual(expect.arrayContaining(['code', 'details.value.percentage', 'details.items.collections']));
  });

  it('completo pasa la validación y vuelve igual al leerlo', () => {
    const d = {
      ...newDraft('BXGY', NY, Date.parse('2026-12-17T20:20:00Z')),
      method: 'AUTOMATIC' as const,
      title: 'Compra una, lleva otra',
      buys: '1',
      buysItems: { target: 'PRODUCTS' as const, products: [{ id: 'gid://shopify/Product/1', title: 'Tabla', variantIds: null }], collections: [] },
      getsQuantity: '1',
      getsItems: { target: 'COLLECTIONS' as const, products: [], collections: [{ id: 'gid://shopify/Collection/2', title: 'Invierno' }] },
      getsKind: 'PERCENTAGE' as const,
      getsValue: '10',
      usesPerOrderEnabled: true,
      usesPerOrder: '1',
      endEnabled: true,
      endDate: '2026-12-26',
      endTime: '19:00',
    };
    expect(validate(d, NY)).toEqual({});
    const input = discountInputSchema.parse(toInput(d, NY));
    expect(input).toMatchObject({
      method: 'AUTOMATIC',
      title: 'Compra una, lleva otra',
      code: '',
      startsAt: '2026-12-17T20:20:00.000Z',
      endsAt: '2026-12-27T00:00:00.000Z',
      details: { type: 'BXGY', buys: { kind: 'QUANTITY', quantity: 1 }, getsValue: { kind: 'PERCENTAGE', percentage: 10 }, usesPerOrderLimit: 1 },
    });
    const back = draftFrom(input, NY);
    expect(back).toMatchObject({ title: d.title, buys: '1', getsValue: '10', endDate: '2026-12-26', endTime: '19:00', usesPerOrderEnabled: true });
    expect(back.buysItems.products).toHaveLength(1);
  });

  it('acepta coma decimal y marca la fecha final anterior al inicio', () => {
    const d = { ...newDraft('ORDER', NY), code: 'NAVIDAD', value: '12,5', endEnabled: true, endDate: '2020-01-01', endTime: '00:00' };
    expect(toInput(d, NY).details).toMatchObject({ value: { kind: 'PERCENTAGE', percentage: 12.5 } });
    expect(Object.keys(validate(d, NY))).toEqual(['endsAt']);
  });

  it('código aleatorio de 12 caracteres sin letras confusas', () => {
    expect(randomCode()).toMatch(/^[A-HJ-NP-Z2-9]{12}$/);
  });
});

describe('resumen "Detalles"', () => {
  it('como en Shopify', () => {
    const d = { ...newDraft('SHIPPING', NY, Date.parse('2026-12-17T20:20:00Z')), code: 'ENVIO', minimumKind: 'QUANTITY' as const, minimum: '3', maxShippingEnabled: true, maxShipping: '20' };
    expect(discountDetails(d, 'USD', '2026-12-17')).toEqual([
      'Todos los clientes',
      'Para todos los países',
      `Se aplica a tarifas de envío de hasta ${new Intl.NumberFormat('es', { style: 'currency', currency: 'USD' }).format(20)}`,
      'Se aplica a compras únicas',
      'Cantidad mínima de 3 artículos',
      'Sin límites de uso',
      'No se puede combinar con otros descuentos',
      'Activo desde hoy',
    ]);
  });
});
