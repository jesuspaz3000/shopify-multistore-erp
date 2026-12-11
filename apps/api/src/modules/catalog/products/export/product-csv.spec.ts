import { describe, expect, it } from 'vitest';
import { csvCell, csvHeader, csvProducts, type ExportProduct, type ExportVariant, productRows, toGrams } from './product-csv.js';

const variant = (over: Partial<ExportVariant> = {}): ExportVariant => ({
  optionValues: [],
  sku: null,
  barcode: null,
  price: '10',
  compareAtPrice: null,
  cost: null,
  taxable: true,
  tracked: true,
  inventoryPolicy: 'DENY',
  requiresShipping: true,
  weight: null,
  weightUnit: 'KILOGRAMS',
  ...over,
});

const product = (over: Partial<ExportProduct> = {}): ExportProduct => ({
  title: 'Taza',
  handle: 'taza',
  descriptionHtml: null,
  vendor: null,
  productType: null,
  category: null,
  tags: [],
  status: 'ACTIVE',
  seoTitle: null,
  seoDescription: null,
  options: [],
  variants: [variant()],
  images: [],
  ...over,
});

describe('productRows', () => {
  it('producto sin opciones: una fila con la opción implícita de Shopify (Title / Default Title)', () => {
    const rows = productRows(product({ tags: ['b', 'a'], category: 'Hogar > Tazas', variants: [variant({ weight: '0.3', sku: 'T-1' })] }));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      Title: 'Taza',
      'URL handle': 'taza',
      Tags: 'b, a',
      'Product category': 'Hogar > Tazas',
      Status: 'active',
      'Option1 name': 'Title',
      'Option1 value': 'Default Title',
      SKU: 'T-1',
      Price: '10',
      'Charge tax': 'true',
      'Inventory tracker': 'shopify',
      'Continue selling when out of stock': 'deny',
      'Weight value (grams)': '300',
      'Weight unit for display': 'kg',
      'Fulfillment service': 'manual',
    });
    expect(rows[0]).not.toHaveProperty('Option2 name');
  });

  it('variantes e imágenes: los datos del producto solo en la primera fila; cada fila suma una variante y/o una imagen', () => {
    const rows = productRows(
      product({
        options: ['Talla', 'Color'],
        variants: [
          variant({ optionValues: ['S', 'Rojo'], inventoryPolicy: 'CONTINUE', tracked: false }),
          variant({ optionValues: ['M', 'Rojo'] }),
        ],
        images: [
          { url: 'https://cdn.shopify.com/a.jpg', alt: 'Frente' },
          { url: 'https://cdn.shopify.com/b.jpg', alt: null },
          { url: 'https://cdn.shopify.com/c.jpg', alt: null },
        ],
      }),
    );
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({
      Title: 'Taza',
      'Option1 name': 'Talla',
      'Option1 value': 'S',
      'Option2 name': 'Color',
      'Option2 value': 'Rojo',
      'Inventory tracker': '',
      'Continue selling when out of stock': 'continue',
      'Product image URL': 'https://cdn.shopify.com/a.jpg',
      'Image position': '1',
      'Image alt text': 'Frente',
    });
    expect(rows[1]).toMatchObject({ 'URL handle': 'taza', 'Option1 value': 'M', 'Option2 value': 'Rojo', 'Image position': '2' });
    expect(rows[1]).not.toHaveProperty('Title');
    expect(rows[1]).not.toHaveProperty('Option1 name');
    // Fila solo de imagen: handle + imagen, sin datos de variante.
    expect(rows[2]).toEqual({ 'URL handle': 'taza', 'Product image URL': 'https://cdn.shopify.com/c.jpg', 'Image position': '3', 'Image alt text': '' });
  });
});

describe('toGrams', () => {
  it('convierte a gramos con hasta 2 decimales', () => {
    expect(toGrams('0.3', 'KILOGRAMS')).toBe('300');
    expect(toGrams('1', 'POUNDS')).toBe('453.59');
    expect(toGrams('2', 'OUNCES')).toBe('56.7');
    expect(toGrams('150', 'GRAMS')).toBe('150');
    expect(toGrams(null, 'GRAMS')).toBe('');
  });
});

describe('CSV', () => {
  it('escapa comas, comillas, saltos de línea y espacios en los bordes', () => {
    expect(csvCell('simple')).toBe('simple');
    expect(csvCell('a, b')).toBe('"a, b"');
    expect(csvCell('dice "hola"')).toBe('"dice ""hola"""');
    expect(csvCell('<p>uno</p>\n<p>dos</p>')).toBe('"<p>uno</p>\n<p>dos</p>"');
    expect(csvCell(' borde')).toBe('" borde"');
  });

  it('encabezado con BOM solo para hojas de cálculo; una línea por fila', () => {
    expect(csvHeader('spreadsheet').startsWith('﻿Title,URL handle,Description,')).toBe(true);
    expect(csvHeader('plain').startsWith('Title,')).toBe(true);
    const lines = csvProducts([product({ title: 'Taza, grande', descriptionHtml: '<p>Hola "mundo"</p>' })]).split('\n');
    expect(lines).toHaveLength(2); // la fila y el salto final
    expect(lines[0].startsWith('"Taza, grande",taza,"<p>Hola ""mundo""</p>",')).toBe(true);
  });
});
