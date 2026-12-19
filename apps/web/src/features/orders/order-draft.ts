import type { DraftOrderDetail, OrderDraftInput, OrderLookupCustomer, OrderLookupProduct, OrderLookupVariant } from '@erp/contracts';

// Estado del formulario "Crear pedido" (y de un borrador abierto) y su traducción al borrador que calcula y guarda la API.

export type WeightUnit = 'KILOGRAMS' | 'GRAMS' | 'POUNDS' | 'OUNCES';
export type Discount = { type: 'PERCENTAGE' | 'FIXED_AMOUNT'; value: number; reason: string };

export type DraftLine =
  | {
      key: string;
      kind: 'variant';
      variantId: string;
      productTitle: string;
      /** null si el producto tiene una sola variante. */
      variantTitle: string | null;
      sku: string | null;
      price: number;
      available: number | null;
      image: string | null;
      quantity: number;
      /** Precio cambiado a mano en Shopify (borradores); se conserva al guardar. */
      priceOverride: number | null;
      /** Descuento de la línea puesto en Shopify (borradores); se conserva al guardar. */
      discount: Discount | null;
    }
  | {
      key: string;
      kind: 'custom';
      title: string;
      price: number;
      quantity: number;
      taxable: boolean;
      requiresShipping: boolean;
      weight: { value: number; unit: WeightUnit } | null;
      discount: Discount | null;
    };

export type DraftState = {
  lines: DraftLine[];
  customer: OrderLookupCustomer | null;
  note: string;
  tags: string[];
  discount: Discount | null;
  shipping: { title: string; price: number } | null;
  currency: string | null;
};

export const emptyDraft = (): DraftState => ({ lines: [], customer: null, note: '', tags: [], discount: null, shipping: null, currency: null });

let seq = 0;
export const lineKey = () => `l${++seq}-${Date.now().toString(36)}`;

/** Agrega las variantes elegidas; las que ya estaban suman 1 a la cantidad (como Shopify). */
export function addVariants(lines: DraftLine[], picked: { product: OrderLookupProduct; variant: OrderLookupVariant }[]): DraftLine[] {
  const next = [...lines];
  for (const { product, variant } of picked) {
    const i = next.findIndex((l) => l.kind === 'variant' && l.variantId === variant.id);
    if (i >= 0) {
      next[i] = { ...next[i]!, quantity: next[i]!.quantity + 1 };
      continue;
    }
    next.push({
      key: lineKey(),
      kind: 'variant',
      variantId: variant.id,
      productTitle: product.title,
      variantTitle: product.variants.length > 1 ? variant.title : null,
      sku: variant.sku,
      price: variant.price,
      available: variant.available,
      image: variant.image ?? product.image,
      quantity: 1,
      priceOverride: null,
      discount: null,
    });
  }
  return next;
}

/** Lo que se manda a la API (cálculo y creación). */
export function toDraftInput(state: DraftState): OrderDraftInput {
  return {
    lineItems: state.lines.map((l) =>
      l.kind === 'variant'
        ? { kind: 'variant', variantId: l.variantId, quantity: l.quantity, priceOverride: l.priceOverride, discount: l.discount }
        : { kind: 'custom', title: l.title, price: l.price, quantity: l.quantity, taxable: l.taxable, requiresShipping: l.requiresShipping, weight: l.weight, discount: l.discount },
    ),
    customerId: state.customer?.id ?? null,
    note: state.note,
    tags: state.tags,
    discount: state.discount,
    shipping: state.shipping,
    currency: state.currency,
  };
}

/** Estado del editor para un borrador de Shopify. */
export function fromDraftOrder(d: DraftOrderDetail): DraftState {
  return {
    lines: d.lines.map((l) => ({ ...l, key: lineKey() })),
    customer: d.customer,
    note: d.note,
    tags: d.tags,
    discount: d.discount,
    shipping: d.shipping,
    currency: d.currency,
  };
}

/** Para saber si hay cambios sin guardar en un borrador. */
export const draftKey = (state: DraftState) => JSON.stringify(toDraftInput(state));

/** Lo que cambia el cálculo de Shopify (la nota y las etiquetas no). */
export const calculationKey = (state: DraftState) => JSON.stringify({ ...toDraftInput(state), note: '', tags: [] });

/** Precio válido escrito por el usuario ("12,5" o "12.50"); null si no lo es. */
export function parsePrice(text: string): number | null {
  const n = Number(text.trim().replace(',', '.'));
  return text.trim() !== '' && Number.isFinite(n) && n >= 0 && n <= 1_000_000_000 ? Math.round(n * 100) / 100 : null;
}
