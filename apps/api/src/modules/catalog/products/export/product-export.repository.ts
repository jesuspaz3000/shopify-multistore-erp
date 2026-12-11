import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, isNull, min } from 'drizzle-orm';
import { DB, type Database } from '../../../../shared/database/database.module.js';
import { inventoryItems } from '../../../inventory/infrastructure/persistence/inventory.schema.js';
import { shopifyResourceLinks } from '../../../sync/infrastructure/persistence/sync.schema.js';
import {
  media,
  productMedia,
  productOptions,
  productOptionValues,
  products,
  productVariants,
  variantOptionValues,
} from '../../infrastructure/persistence/catalog.schema.js';

/**
 * Lecturas de la exportación a CSV: todo lo de un grupo de productos en pocas consultas
 * (una por tabla, no una por producto), para exportar miles sin miles de consultas.
 */
@Injectable()
export class ProductExportRepository {
  constructor(@Inject(DB) private readonly db: Database) {}

  async load(tenantId: number, productIds: number[]) {
    const [rows, options, values, variants, links, images] = await Promise.all([
      this.db
        .select()
        .from(products)
        .where(and(eq(products.tenantId, tenantId), inArray(products.id, productIds), isNull(products.deletedAt))),
      this.db
        .select({
          id: productOptions.id,
          productId: productOptions.productId,
          name: productOptions.name,
        })
        .from(productOptions)
        .where(and(eq(productOptions.tenantId, tenantId), inArray(productOptions.productId, productIds)))
        .orderBy(asc(productOptions.position)),
      this.db
        .select({
          id: productOptionValues.id,
          optionId: productOptionValues.optionId,
          name: productOptionValues.name,
        })
        .from(productOptionValues)
        .where(and(eq(productOptionValues.tenantId, tenantId), inArray(productOptionValues.productId, productIds))),
      this.db
        .select({ variant: productVariants, item: inventoryItems })
        .from(productVariants)
        .innerJoin(inventoryItems, eq(inventoryItems.id, productVariants.inventoryItemId))
        .where(and(eq(productVariants.tenantId, tenantId), inArray(productVariants.productId, productIds), isNull(productVariants.deletedAt)))
        .orderBy(asc(productVariants.position), asc(productVariants.id)),
      this.db
        .select({
          variantId: variantOptionValues.variantId,
          optionValueId: variantOptionValues.optionValueId,
        })
        .from(variantOptionValues)
        .innerJoin(productVariants, eq(productVariants.id, variantOptionValues.variantId))
        .where(and(eq(variantOptionValues.tenantId, tenantId), inArray(productVariants.productId, productIds))),
      // Imágenes en orden, con su URL pública en Shopify si llegaron de (o se subieron a) alguna tienda.
      this.db
        .select({
          productId: productMedia.productId,
          mediaId: media.id,
          alt: media.alt,
          remoteUrl: min(shopifyResourceLinks.remoteUrl),
        })
        .from(productMedia)
        .innerJoin(media, eq(media.id, productMedia.mediaId))
        .leftJoin(
          shopifyResourceLinks,
          and(
            eq(shopifyResourceLinks.tenantId, tenantId),
            eq(shopifyResourceLinks.resourceType, 'MEDIA'),
            eq(shopifyResourceLinks.erpId, media.id),
            isNull(shopifyResourceLinks.unlinkedAt),
          ),
        )
        .where(and(eq(productMedia.tenantId, tenantId), inArray(productMedia.productId, productIds)))
        .groupBy(productMedia.productId, productMedia.position, media.id)
        .orderBy(asc(productMedia.position)),
    ]);
    return { rows, options, values, variants, links, images };
  }
}
