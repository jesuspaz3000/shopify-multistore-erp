import type { InventoryPolicy, ProductExportFormat, ProductStatus, WeightUnit } from '@erp/contracts';

// CSV de productos con el formato actual de Shopify (plantilla oficial product_template.csv):
// help.shopify.com/en/manual/products/import-export/using-csv
// Se puede abrir en Excel o volver a importar en Shopify (Productos > Importar).

/** Producto listo para exportar (lo que arma el repositorio de exportación). */
export type ExportProduct = {
  title: string;
  handle: string;
  descriptionHtml: string | null;
  vendor: string | null;
  productType: string | null;
  /** Ruta completa de la categoría de Shopify ("Ropa > Camisetas"). */
  category: string | null;
  tags: string[];
  status: ProductStatus;
  seoTitle: string | null;
  seoDescription: string | null;
  /** Nombres de las opciones, en orden (Talla, Color…). Vacío = producto sin opciones. */
  options: string[];
  variants: ExportVariant[];
  images: { url: string; alt: string | null }[];
};

export type ExportVariant = {
  /** Valor de cada opción, en el orden de `options`. */
  optionValues: string[];
  sku: string | null;
  barcode: string | null;
  price: string | null;
  compareAtPrice: string | null;
  cost: string | null;
  taxable: boolean;
  tracked: boolean;
  inventoryPolicy: InventoryPolicy;
  requiresShipping: boolean;
  weight: string | null;
  weightUnit: WeightUnit;
};

/**
 * Columnas, con los nombres y el orden de la plantilla de Shopify. Solo las que el ERP tiene: una columna
 * ausente conserva su valor al reimportar en Shopify, mientras que una vacía lo borraría (por eso no van
 * "Published on online store" ni "Inventory quantity": el stock por bodega va en su propio archivo).
 */
export const PRODUCT_CSV_COLUMNS = [
  'Title',
  'URL handle',
  'Description',
  'Vendor',
  'Product category',
  'Type',
  'Tags',
  'Status',
  'SKU',
  'Variant Barcodes',
  'Option1 name',
  'Option1 value',
  'Option1 Linked To',
  'Option2 name',
  'Option2 value',
  'Option2 Linked To',
  'Option3 name',
  'Option3 value',
  'Option3 Linked To',
  'Price',
  'Compare-at price',
  'Cost per item',
  'Charge tax',
  'Inventory tracker',
  'Continue selling when out of stock',
  'Weight value (grams)',
  'Weight unit for display',
  'Requires shipping',
  'Fulfillment service',
  'Product image URL',
  'Image position',
  'Image alt text',
  'SEO title',
  'SEO description',
] as const;

type Column = (typeof PRODUCT_CSV_COLUMNS)[number];
type Row = Partial<Record<Column, string>>;

/** Gramos por unidad (Shopify pide el peso en gramos y aparte la unidad en que se muestra). */
const GRAMS: Record<WeightUnit, number> = {
  GRAMS: 1,
  KILOGRAMS: 1000,
  OUNCES: 28.349523125,
  POUNDS: 453.59237,
};
const DISPLAY_UNIT: Record<WeightUnit, string> = {
  GRAMS: 'g',
  KILOGRAMS: 'kg',
  OUNCES: 'oz',
  POUNDS: 'lb',
};

/** Peso en gramos, sin decimales de más (0.3 kg -> "300"; 1 lb -> "453.59"). */
export function toGrams(weight: string | null, unit: WeightUnit): string {
  if (weight === null || weight === '') return '';
  const grams = Math.round(Number(weight) * GRAMS[unit] * 100) / 100;
  return Number.isFinite(grams) ? String(grams) : '';
}

const bool = (value: boolean) => (value ? 'true' : 'false');

/**
 * Filas de un producto, como las exporta Shopify: la primera lleva los datos del producto, la primera
 * variante y la primera imagen; las siguientes, el handle con la variante y/o imagen que toque.
 * Sin opciones, Shopify usa la opción implícita "Title" / "Default Title".
 */
export function productRows(product: ExportProduct): Row[] {
  const options = product.options.length > 0 ? product.options.slice(0, 3) : ['Title'];
  const variants = product.variants.length > 0 ? product.variants : [];
  const total = Math.max(1, variants.length, product.images.length);
  const rows: Row[] = [];

  for (let i = 0; i < total; i++) {
    const row: Row = { 'URL handle': product.handle };
    if (i === 0) {
      Object.assign(row, {
        Title: product.title,
        Description: product.descriptionHtml ?? '',
        Vendor: product.vendor ?? '',
        'Product category': product.category ?? '',
        Type: product.productType ?? '',
        Tags: product.tags.join(', '),
        Status: product.status.toLowerCase(),
        'SEO title': product.seoTitle ?? '',
        'SEO description': product.seoDescription ?? '',
      } satisfies Row);
    }

    const variant = variants[i];
    if (variant) {
      options.forEach((name, o) => {
        const n = (o + 1) as 1 | 2 | 3;
        // El nombre de la opción solo va en la primera fila (como en la exportación de Shopify).
        if (i === 0) row[`Option${n} name`] = name;
        row[`Option${n} value`] = product.options.length > 0 ? (variant.optionValues[o] ?? '') : 'Default Title';
      });
      Object.assign(row, {
        SKU: variant.sku ?? '',
        'Variant Barcodes': variant.barcode ?? '',
        Price: variant.price ?? '',
        'Compare-at price': variant.compareAtPrice ?? '',
        'Cost per item': variant.cost ?? '',
        'Charge tax': bool(variant.taxable),
        'Inventory tracker': variant.tracked ? 'shopify' : '',
        'Continue selling when out of stock': variant.inventoryPolicy === 'CONTINUE' ? 'continue' : 'deny',
        'Weight value (grams)': toGrams(variant.weight, variant.weightUnit),
        'Weight unit for display': DISPLAY_UNIT[variant.weightUnit],
        'Requires shipping': bool(variant.requiresShipping),
        'Fulfillment service': 'manual',
      } satisfies Row);
    }

    const image = product.images[i];
    if (image) {
      Object.assign(row, {
        'Product image URL': image.url,
        'Image position': String(i + 1),
        'Image alt text': image.alt ?? '',
      } satisfies Row);
    }
    rows.push(row);
  }
  return rows;
}

/** Celda CSV (RFC 4180): entre comillas si lleva coma, comillas, saltos de línea o espacios en los bordes. */
export function csvCell(value: string): string {
  return /[",\r\n]|^\s|\s$/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

const csvLine = (cells: readonly string[]) => cells.map(csvCell).join(',');

/** Encabezado del archivo (con BOM para hojas de cálculo: así Excel reconoce UTF-8 y las tildes). */
export function csvHeader(format: ProductExportFormat): string {
  return (format === 'spreadsheet' ? '﻿' : '') + csvLine(PRODUCT_CSV_COLUMNS) + '\n';
}

/** Líneas CSV de un grupo de productos (cada una termina en salto de línea, LF como pide Shopify). */
export function csvProducts(products: ExportProduct[]): string {
  let out = '';
  for (const product of products) {
    for (const row of productRows(product)) out += csvLine(PRODUCT_CSV_COLUMNS.map((c) => row[c] ?? '')) + '\n';
  }
  return out;
}
