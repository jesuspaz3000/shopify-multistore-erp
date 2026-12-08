import { DEFAULT_VARIANT_TITLE, type ProductResponse } from '@erp/contracts';
import { publishedQuantity, type StockRule } from '../../inventory/stock/stock-rules.js';

// Traducción PURA del producto del ERP al ProductSetInput de Shopify (mutación productSet).

/** Bodega del ERP que abastece la tienda: su ubicación en Shopify y la regla de stock. */
export type PushLocation = { locationId: number; locationGid: string; rule: StockRule };

/** Opción implícita de Shopify para un producto sin opciones. */
const DEFAULT_OPTION = 'Title';

/**
 * - `variantGids`: variante del ERP -> su GID en la tienda (las que no tienen se CREAN en Shopify).
 * - `locations`: para las variantes nuevas se publica su stock inicial en cada ubicación (con la regla).
 * Las variantes que están en Shopify y ya no en el ERP se eliminan (productSet deja exactamente las enviadas).
 * - `collectionGids`: colecciones MANUALES de la tienda donde debe quedar el producto (reemplaza las manuales
 *   que tenga; las automáticas no se afectan). undefined = no se tocan.
 * La multimedia no se toca (sin `files`, Shopify conserva las imágenes).
 */
export function toProductSetInput(
  product: ProductResponse,
  variantGids: Map<number, string>,
  locations: PushLocation[],
  collectionGids?: string[],
) {
  const options = product.options.length > 0 ? product.options : [{ name: DEFAULT_OPTION, values: [DEFAULT_VARIANT_TITLE] }];
  return {
    title: product.title,
    descriptionHtml: product.description ?? '',
    vendor: product.vendor ?? '',
    productType: product.productType ?? '',
    category: product.category?.id ?? null,
    status: product.status,
    tags: product.tags,
    handle: product.handle,
    redirectNewHandle: true, // si cambió la URL, la vieja redirige a la nueva
    seo: { title: product.seoTitle, description: product.seoDescription },
    ...(collectionGids ? { collections: collectionGids } : {}),
    productOptions: options.map((o, i) => ({ name: o.name, position: i + 1, values: o.values.map((name) => ({ name })) })),
    variants: product.variants.map((v, index) => {
      const gid = variantGids.get(v.id);
      const optionValues =
        product.options.length > 0
          ? product.options.map((o, i) => ({ optionName: o.name, name: v.optionValues[i] }))
          : [{ optionName: DEFAULT_OPTION, name: DEFAULT_VARIANT_TITLE }];
      // Stock solo al crear la variante en Shopify; el de las existentes lo envía la cola de stock (por diferencia).
      const inventoryQuantities =
        !gid && v.tracked
          ? locations.flatMap((l) => {
              const available = v.levels.find((x) => x.locationId === l.locationId)?.available ?? 0;
              const quantity = publishedQuantity(l.rule, available);
              return quantity === null ? [] : [{ locationId: l.locationGid, name: 'available', quantity }];
            })
          : undefined;
      return {
        ...(gid ? { id: gid } : {}),
        position: index + 1,
        optionValues,
        price: v.price,
        compareAtPrice: v.compareAtPrice,
        sku: v.sku ?? '',
        barcode: v.barcode ?? '',
        inventoryPolicy: v.inventoryPolicy,
        taxable: v.taxable,
        inventoryItem: {
          tracked: v.tracked,
          requiresShipping: v.requiresShipping,
          cost: v.cost,
          measurement: { weight: { value: v.weight ? Number(v.weight) : 0, unit: v.weightUnit } },
          countryCodeOfOrigin: v.countryCodeOfOrigin,
          harmonizedSystemCode: v.harmonizedSystemCode,
        },
        ...(inventoryQuantities?.length ? { inventoryQuantities } : {}),
      };
    }),
  };
}
