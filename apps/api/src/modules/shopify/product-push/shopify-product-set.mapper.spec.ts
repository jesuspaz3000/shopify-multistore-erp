import type { ProductResponse, VariantResponse } from '@erp/contracts';
import { describe, expect, it } from 'vitest';
import { toProductSetInput } from './shopify-product-set.mapper.js';

const variant = (over: Partial<VariantResponse> = {}): VariantResponse => ({
  id: 1,
  title: 'Default Title',
  optionValues: [],
  sku: null,
  barcode: null,
  price: '10',
  compareAtPrice: null,
  cost: null,
  tracked: true,
  inventoryPolicy: 'DENY',
  requiresShipping: true,
  taxable: true,
  weight: null,
  weightUnit: 'KILOGRAMS',
  countryCodeOfOrigin: null,
  harmonizedSystemCode: null,
  inventoryItemId: 11,
  available: 0,
  levels: [],
  ...over,
});

const product = (over: Partial<ProductResponse> = {}): ProductResponse => ({
  id: 1,
  title: 'Taza',
  handle: 'taza',
  description: null,
  vendor: null,
  productType: null,
  category: null,
  status: 'ACTIVE',
  collections: [],
  tags: [],
  seoTitle: null,
  seoDescription: null,
  options: [],
  media: [],
  variants: [variant()],
  shopify: [],
  currency: 'PEN',
  version: 1,
  createdAt: '',
  updatedAt: '',
  ...over,
});

const central = { locationId: 5, locationGid: 'gid://shopify/Location/1', rule: { mode: 'PERCENTAGE' as const, percentage: 50, buffer: null } };

describe('toProductSetInput', () => {
  it('producto sin opciones: usa la opción implícita de Shopify (Title / Default Title) y textos vacíos en vez de null', () => {
    const input = toProductSetInput(product(), new Map([[1, 'gid://shopify/ProductVariant/9']]), []);
    expect(input).toMatchObject({ descriptionHtml: '', vendor: '', productType: '', category: null });
    expect(input.productOptions).toEqual([{ name: 'Title', position: 1, values: [{ name: 'Default Title' }] }]);
    expect(input.variants[0]).toMatchObject({ id: 'gid://shopify/ProductVariant/9', optionValues: [{ optionName: 'Title', name: 'Default Title' }], sku: '' });
    expect(input.variants[0]).not.toHaveProperty('inventoryQuantities');
  });

  it('variante nueva: sin id y con su stock inicial publicado según la regla de la bodega', () => {
    const p = product({
      options: [{ name: 'Talla', values: ['S', 'M'] }],
      variants: [
        variant({ id: 1, optionValues: ['S'], weight: '0.3' }),
        variant({ id: 2, optionValues: ['M'], levels: [{ locationId: 5, available: 7 }] }),
      ],
    });
    const input = toProductSetInput(p, new Map([[1, 'gid://shopify/ProductVariant/9']]), [central]);
    expect(input.variants[0]).toMatchObject({ id: 'gid://shopify/ProductVariant/9', position: 1, inventoryItem: { measurement: { weight: { value: 0.3, unit: 'KILOGRAMS' } } } });
    expect(input.variants[1]).not.toHaveProperty('id');
    expect(input.variants[1]).toMatchObject({ position: 2, optionValues: [{ optionName: 'Talla', name: 'M' }] });
    // 50 % de 7 = 3 (hacia abajo: nunca se publica más de lo que hay).
    expect(input.variants[1].inventoryQuantities).toEqual([{ locationId: 'gid://shopify/Location/1', name: 'available', quantity: 3 }]);
  });

  it('no publica stock de variantes sin control de stock ni en bodegas con regla manual', () => {
    const manual = { ...central, rule: { mode: 'MANUAL' as const, percentage: null, buffer: null } };
    expect(toProductSetInput(product({ variants: [variant({ tracked: false })] }), new Map(), [central]).variants[0]).not.toHaveProperty('inventoryQuantities');
    expect(toProductSetInput(product(), new Map(), [manual]).variants[0]).not.toHaveProperty('inventoryQuantities');
  });

  it('colecciones: solo se envían si se indican (sin indicar, Shopify conserva las que tiene)', () => {
    expect(toProductSetInput(product(), new Map(), [])).not.toHaveProperty('collections');
    expect(toProductSetInput(product(), new Map(), [], []).collections).toEqual([]);
    expect(toProductSetInput(product(), new Map(), [], ['gid://shopify/Collection/1']).collections).toEqual(['gid://shopify/Collection/1']);
  });
});
