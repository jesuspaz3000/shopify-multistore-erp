import { describe, expect, it } from 'vitest';
import type { DraftOrderDetail, OrderLookupProduct } from '@erp/contracts';
import { addVariants, calculationKey, draftKey, emptyDraft, fromDraftOrder, parsePrice, toDraftInput } from './order-draft';
import { duration, itemsLabel, orderDate } from './order-labels';

const wax: OrderLookupProduct = {
  id: 'gid://shopify/Product/1',
  title: 'Cera',
  image: 'https://cdn.example.com/cera.jpg',
  variants: [
    { id: 'gid://shopify/ProductVariant/1', title: 'Normal', sku: 'C-1', price: 24.95, available: 9, image: null },
    { id: 'gid://shopify/ProductVariant/2', title: 'Especial', sku: null, price: 49.95, available: 0, image: 'https://cdn.example.com/esp.jpg' },
  ],
};
const board: OrderLookupProduct = {
  id: 'gid://shopify/Product/2',
  title: 'Tabla',
  image: null,
  variants: [{ id: 'gid://shopify/ProductVariant/3', title: 'Tabla', sku: null, price: 600, available: null, image: null }],
};

describe('addVariants', () => {
  it('agrega cada variante una vez y suma 1 si ya estaba', () => {
    let lines = addVariants([], [
      { product: wax, variant: wax.variants[0]! },
      { product: board, variant: board.variants[0]! },
    ]);
    expect(lines).toMatchObject([
      { kind: 'variant', variantId: 'gid://shopify/ProductVariant/1', productTitle: 'Cera', variantTitle: 'Normal', price: 24.95, image: 'https://cdn.example.com/cera.jpg', quantity: 1 },
      // Producto de una sola variante: sin nombre de variante.
      { kind: 'variant', variantId: 'gid://shopify/ProductVariant/3', productTitle: 'Tabla', variantTitle: null, quantity: 1 },
    ]);
    lines = addVariants(lines, [{ product: wax, variant: wax.variants[0]! }, { product: wax, variant: wax.variants[1]! }]);
    expect(lines.map((l) => l.quantity)).toEqual([2, 1, 1]);
    expect(lines[2]).toMatchObject({ variantTitle: 'Especial', image: 'https://cdn.example.com/esp.jpg' });
  });
});

describe('toDraftInput', () => {
  it('manda las líneas, el cliente y lo demás a la API', () => {
    const state = {
      ...emptyDraft(),
      lines: [
        ...addVariants([], [{ product: board, variant: board.variants[0]! }]),
        { key: 'c', kind: 'custom' as const, title: 'Envoltura', price: 3.5, quantity: 2, taxable: false, requiresShipping: true, weight: { value: 0.2, unit: 'KILOGRAMS' as const }, discount: null },
      ],
      customer: { id: 'gid://shopify/Customer/7', name: 'Ana', email: null, phone: null, ordersCount: 0, address: null },
      tags: ['erp'],
      discount: { type: 'PERCENTAGE' as const, value: 10, reason: '' },
      currency: 'PEN',
    };
    expect(toDraftInput(state)).toEqual({
      lineItems: [
        { kind: 'variant', variantId: 'gid://shopify/ProductVariant/3', quantity: 1, priceOverride: null, discount: null },
        { kind: 'custom', title: 'Envoltura', price: 3.5, quantity: 2, taxable: false, requiresShipping: true, weight: { value: 0.2, unit: 'KILOGRAMS' }, discount: null },
      ],
      customerId: 'gid://shopify/Customer/7',
      note: '',
      tags: ['erp'],
      discount: { type: 'PERCENTAGE', value: 10, reason: '' },
      shipping: null,
      currency: 'PEN',
    });
  });
  it('la nota y las etiquetas no vuelven a calcular', () => {
    const a = { ...emptyDraft(), lines: addVariants([], [{ product: board, variant: board.variants[0]! }]) };
    expect(calculationKey({ ...a, note: 'hola', tags: ['x'] })).toBe(calculationKey(a));
    expect(calculationKey({ ...a, currency: 'PEN' })).not.toBe(calculationKey(a));
  });
});

describe('borradores', () => {
  const detail: DraftOrderDetail = {
    id: '344-9',
    shop: { id: 344, name: 'Yisus Store', currency: 'USD' },
    name: '#D9',
    status: 'OPEN',
    createdAt: '2026-11-27T14:04:05Z',
    updatedAt: '2026-11-27T14:04:05Z',
    invoiceSentAt: null,
    order: null,
    adminUrl: null,
    company: 'Snowdevil',
    customer: { id: 'gid://shopify/Customer/7', name: 'Karine Ruby', email: null, phone: null, ordersCount: 2, address: null },
    lines: [
      {
        kind: 'variant',
        variantId: 'gid://shopify/ProductVariant/3',
        productTitle: 'Tabla',
        variantTitle: null,
        sku: null,
        price: 600,
        available: 3,
        image: null,
        quantity: 1,
        priceOverride: 550,
        discount: { type: 'PERCENTAGE', value: 5, reason: 'Promo' },
      },
    ],
    note: 'Llamar antes',
    tags: ['b2b'],
    discount: null,
    shipping: { title: 'Express', price: 12 },
    currency: null,
  };

  it('abre el borrador en el editor y conserva lo que no se edita', () => {
    const state = fromDraftOrder(detail);
    expect(state).toMatchObject({ customer: { name: 'Karine Ruby' }, note: 'Llamar antes', tags: ['b2b'], shipping: { title: 'Express', price: 12 }, currency: null });
    expect(toDraftInput(state).lineItems).toEqual([
      { kind: 'variant', variantId: 'gid://shopify/ProductVariant/3', quantity: 1, priceOverride: 550, discount: { type: 'PERCENTAGE', value: 5, reason: 'Promo' } },
    ]);
  });

  it('detecta cambios sin guardar (las claves de las líneas no cuentan)', () => {
    const a = fromDraftOrder(detail);
    expect(draftKey(fromDraftOrder(detail))).toBe(draftKey(a));
    expect(draftKey({ ...a, note: 'otra' })).not.toBe(draftKey(a));
  });
});

describe('formatos', () => {
  it('lee precios con coma o punto', () => {
    expect(parsePrice('12,5')).toBe(12.5);
    expect(parsePrice(' 3.999 ')).toBe(4);
    expect(parsePrice('')).toBeNull();
    expect(parsePrice('-1')).toBeNull();
    expect(parsePrice('abc')).toBeNull();
  });
  it('fecha de la lista como en Shopify', () => {
    const now = new Date(2026, 11, 18, 21, 0);
    expect(orderDate(new Date(2026, 11, 18, 19, 45).toISOString(), now)).toBe('Hoy a las 19:45');
    expect(orderDate(new Date(2026, 11, 17, 9, 5).toISOString(), now)).toBe('Ayer a las 9:05');
    expect(orderDate(new Date(2026, 11, 15, 18, 0).toISOString(), now)).toBe('martes a las 18:00');
    expect(orderDate(new Date(2026, 10, 3, 10, 0).toISOString(), now)).toBe('3 nov a las 10:00');
    expect(orderDate(new Date(2025, 10, 3, 10, 0).toISOString(), now)).toBe('3 nov 2025 a las 10:00');
  });
  it('duraciones y artículos', () => {
    expect(duration(45 * 60)).toBe('45 min');
    expect(duration(2 * 3600 + 5 * 60)).toBe('2 h 5 min');
    expect(duration(3 * 86400 + 4 * 3600)).toBe('3 d 4 h');
    expect(itemsLabel(1)).toBe('1 artículo');
    expect(itemsLabel(3)).toBe('3 artículos');
  });
});
