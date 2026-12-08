import { HttpException, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ProductResponse } from '@erp/contracts';
import type { Env } from '../../../config/env.schema.js';
import { ProductsService } from '../../catalog/products/products.service.js';
import { type LinkInput, ShopifyImportRepository } from '../import/shopify-import.repository.js';
import { ShopifyConnectionService } from '../shopify-connection.service.js';
import { type ProductPushRow, ShopifyProductPushRepository } from './shopify-product-push.repository.js';
import { toProductSetInput } from './shopify-product-set.mapper.js';

/**
 * productSet deja el producto de Shopify IGUAL al enviado (datos, opciones y variantes; las variantes
 * sin id se crean y las que faltan se eliminan). Es idempotente por naturaleza: enviar dos veces el
 * mismo estado no cambia nada, así que un reintento nunca hace daño.
 */
export const PRODUCT_SET_MUTATION = /* GraphQL */ `
  mutation ErpProductPush($identifier: ProductSetIdentifiers!, $input: ProductSetInput!) {
    productSet(identifier: $identifier, input: $input, synchronous: true) {
      product {
        id
        updatedAt
        variants(first: 250) {
          pageInfo { hasNextPage endCursor }
          nodes { id position inventoryItem { id } }
        }
      }
      userErrors { field message code }
    }
  }
`;

/** Resto de variantes (productos con más de 250). */
const PRODUCT_VARIANTS_QUERY = /* GraphQL */ `
  query ErpProductPushVariants($id: ID!, $after: String) {
    product(id: $id) {
      variants(first: 250, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes { id position inventoryItem { id } }
      }
    }
  }
`;

/** Colección manual nueva en la tienda (se crea al enviar un producto que está en ella). */
export const COLLECTION_CREATE_MUTATION = /* GraphQL */ `
  mutation ErpCollectionCreate($input: CollectionInput!) {
    collectionCreate(input: $input) {
      collection { id }
      userErrors { field message }
    }
  }
`;

type CollectionCreatePayload = { collectionCreate: { collection: { id: string } | null; userErrors: { field: string[] | null; message: string }[] } };

/** Shopify rechazó algo del envío: se guarda su mensaje y se reintenta más tarde. */
class ShopifyRejected extends Error {}

type VariantNode = { id: string; position: number; inventoryItem: { id: string } };
type VariantPage = { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: VariantNode[] };
type ProductSetPayload = {
  productSet: {
    product: { id: string; updatedAt: string; variants: VariantPage } | null;
    userErrors: { field: string[] | null; message: string; code: string | null }[];
  };
};

const BATCH = 20;
const MAX_ATTEMPTS = 6;

/** Envía a Shopify los productos cambiados en el ERP (cola shopify_product_pushes). */
@Injectable()
export class ShopifyProductPushService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(ShopifyProductPushService.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly repo: ShopifyProductPushRepository,
    private readonly links: ShopifyImportRepository,
    private readonly products: ProductsService,
    private readonly connection: ShopifyConnectionService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  onApplicationBootstrap() {
    // Mismo intervalo que el stock: un cambio llega a Shopify en segundos.
    const every = this.config.get('SHOPIFY_STOCK_PUSH_INTERVAL_MS', { infer: true });
    if (every > 0) {
      this.timer = setInterval(() => void this.processDue(), every);
      this.timer.unref();
    }
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  /** Procesa los envíos que tocan ahora. Devuelve cuántos procesó. */
  async processDue(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    let processed = 0;
    try {
      for (;;) {
        const rows = await this.repo.claimDue(BATCH);
        if (rows.length === 0) break;
        for (const row of rows) await this.push(row);
        processed += rows.length;
        if (rows.length < BATCH) break;
      }
    } catch (error) {
      this.logger.error('Falló el envío de productos a Shopify', error instanceof Error ? error.stack : error);
    } finally {
      this.running = false;
    }
    return processed;
  }

  private async push(row: ProductPushRow): Promise<void> {
    try {
      const product = await this.products.forShopify(row.tenantId, row.productId);
      if (!product) return await this.repo.markSkipped(row, 'El producto se eliminó en el ERP');
      const { productGid, variantGids } = await this.repo.links(row.shopId, row.productId);
      if (!productGid) return await this.repo.markSkipped(row, 'El producto ya no está vinculado a esta tienda de Shopify');
      const locations = await this.repo.pushLocations(row.shopId);
      const collectionGids = await this.collectionGids(row, product.collections);

      const data = await this.connection.graphql<ProductSetPayload>(row.tenantId, row.shopId, PRODUCT_SET_MUTATION, {
        identifier: { id: productGid },
        input: toProductSetInput(product, variantGids, locations, collectionGids),
      });
      const result = data.productSet;
      if (result.userErrors.length > 0 || !result.product) {
        const message = result.userErrors.map((e) => e.message).join('; ') || 'Shopify no devolvió el producto';
        return await this.repo.markFailed(row, `Shopify: ${message}`, MAX_ATTEMPTS);
      }

      // Vínculos: las variantes vuelven en el orden enviado (position), incluidas las recién creadas.
      const nodes = await this.allVariants(row, result.product.id, result.product.variants);
      const byPosition = new Map(nodes.map((n) => [n.position, n]));
      const toLink: LinkInput[] = [
        // updatedAt de Shopify tras el envío: la próxima importación ve el producto "sin cambios".
        { resourceType: 'PRODUCT', erpId: product.id, shopifyGid: result.product.id, shopifyUpdatedAt: new Date(result.product.updatedAt) },
      ];
      product.variants.forEach((v, i) => {
        const node = byPosition.get(i + 1);
        if (!node) return;
        toLink.push({ resourceType: 'PRODUCT_VARIANT', erpId: v.id, shopifyGid: node.id });
        toLink.push({ resourceType: 'INVENTORY_ITEM', erpId: v.inventoryItemId, shopifyGid: node.inventoryItem.id });
      });
      await this.repo.transaction(async (tx) => {
        await this.repo.unlinkMissingVariants(row.shopId, product.id, nodes.flatMap((n) => [n.id, n.inventoryItem.id]), tx);
        await this.links.upsertLinks(row.tenantId, row.shopId, toLink, tx);
        await this.repo.markDone(row, tx);
      });
    } catch (error) {
      if (error instanceof ShopifyRejected) return await this.repo.markFailed(row, error.message, MAX_ATTEMPTS);
      // Tienda desconectada, Shopify caído o limitando, red: se reintenta más tarde.
      const message = error instanceof HttpException || error instanceof Error ? error.message : 'Error desconocido';
      if (!(error instanceof HttpException)) this.logger.error(`Envío del producto ${row.productId} falló`, error instanceof Error ? error.stack : error);
      await this.repo.markFailed(row, message, MAX_ATTEMPTS);
    }
  }

  /**
   * GIDs de las colecciones manuales del producto en la tienda; las que aún no existen allí se crean.
   * undefined si las colecciones de la tienda nunca se importaron (así no se quitan las que tiene en Shopify).
   */
  private async collectionGids(row: ProductPushRow, collections: ProductResponse['collections']): Promise<string[] | undefined> {
    const manual = collections.filter((c) => c.type === 'MANUAL');
    const { imported, gids } = await this.repo.collectionLinks(row.shopId, manual.map((c) => c.id));
    if (!imported) return undefined;
    const result: string[] = [];
    for (const collection of manual) {
      let gid = gids.get(collection.id);
      if (!gid) {
        const data = await this.connection.graphql<CollectionCreatePayload>(row.tenantId, row.shopId, COLLECTION_CREATE_MUTATION, {
          input: { title: collection.title, handle: collection.handle },
        });
        const created = data.collectionCreate;
        if (!created.collection) {
          const message = created.userErrors.map((e) => e.message).join('; ') || 'error desconocido';
          throw new ShopifyRejected(`Shopify: no se pudo crear la colección "${collection.title}": ${message}`);
        }
        gid = created.collection.id;
        await this.repo.transaction((tx) =>
          this.links.upsertLinks(row.tenantId, row.shopId, [{ resourceType: 'COLLECTION', erpId: collection.id, shopifyGid: gid! }], tx),
        );
      }
      result.push(gid);
    }
    return result;
  }

  private async allVariants(row: ProductPushRow, productGid: string, first: VariantPage): Promise<VariantNode[]> {
    const nodes = [...first.nodes];
    let page = first;
    while (page.pageInfo.hasNextPage) {
      const data = await this.connection.graphql<{ product: { variants: VariantPage } | null }>(row.tenantId, row.shopId, PRODUCT_VARIANTS_QUERY, {
        id: productGid,
        after: page.pageInfo.endCursor,
      });
      if (!data.product) break;
      page = data.product.variants;
      nodes.push(...page.nodes);
    }
    return nodes;
  }
}
