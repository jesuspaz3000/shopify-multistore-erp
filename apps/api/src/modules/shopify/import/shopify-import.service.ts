import { BadRequestException, ConflictException, HttpException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  COLLECTION_SORT_ORDERS,
  type CollectionSortOrder,
  MAX_IMPORT_WARNINGS,
  MEDIA_MAX_BYTES,
  type ProductResponse,
  productInputSchema,
  type ShopifyImportResponse,
  type ShopifyImportWarning,
  type ShopifyProductPullResponse,
} from '@erp/contracts';
import type { TenantContext } from '../../../shared/http/request-context.js';
import { AuditService } from '../../audit/audit.service.js';
import { MediaService } from '../../catalog/media/media.service.js';
import type { ShopifyPollResult } from '../../sync/infrastructure/persistence/sync.schema.js';
import { HANDLE_TAKEN, ProductsService } from '../../catalog/products/products.service.js';
import { CollectionsService } from '../../catalog/collections/collections.service.js';
import { sanitizeDescription } from '../../catalog/products/sanitize-description.js';
import { TaxonomyService } from '../../catalog/taxonomy/taxonomy.service.js';
import { nextAvailableSlug, slugify } from '../../identity/slug.js';
import { StockService } from '../../inventory/stock/stock.service.js';
import { ShopsService } from '../../shops/shops.service.js';
import { type ParsedSources, parseSources } from '../collections/collection-source.mapper.js';
import {
  COLLECTION_IDS_QUERY,
  COLLECTION_PRODUCTS_QUERY,
  COLLECTION_QUERY,
  type ProductIdPage,
  type ShopifyCollection,
  SOURCE_SELECTIONS_QUERY,
} from '../collections/shopify-collection.queries.js';
import { ShopifyCustomerImportService } from '../customers/shopify-customer-import.service.js';
import { ShopifySegmentImportService } from '../segments/shopify-segment-import.service.js';
import { ShopifyConnectionService } from '../shopify-connection.service.js';
import {
  LOCATION_LEVELS_QUERY,
  LOCATIONS_QUERY,
  type PageInfo,
  PRODUCT_EXTRAS_QUERY,
  PRODUCT_IDS_QUERY,
  PRODUCT_QUERY,
  type ProductExtrasPayload,
  type ShopifyLocationNode,
  updatedSince,
} from './shopify-import.queries.js';
import { type LinkInput, ShopifyImportRepository } from './shopify-import.repository.js';
import { type ShopifyMediaNode, type ShopifyProductNode, type ShopifyVariantNode, toProductInput } from './shopify-product.mapper.js';

type ProductSummary = { id: string; title: string; updatedAt: string; category: { id: string } | null };
type ProductPayload = { product: (ShopifyProductNode & { variants: { pageInfo: PageInfo; nodes: ShopifyVariantNode[] } }) | null };

const IMAGE_TIMEOUT_MS = 30_000;
/** Margen al buscar cambios: relojes distintos (Shopify / ERP) no hacen perder nada; reprocesar no duplica. */
const POLL_OVERLAP_MS = 2 * 60_000;
const legacyId = (gid: string) => {
  const n = Number(gid.split('/').pop());
  return Number.isSafeInteger(n) ? n : null;
};

/**
 * "Importar desde Shopify": trae a la empresa las ubicaciones (como bodegas), los productos (con
 * opciones, variantes e imágenes) y el stock disponible de una tienda conectada.
 * Es repetible: los vínculos por GID (shopify_resource_links) evitan duplicar; un producto que no
 * cambió en Shopify desde la última importación no se vuelve a escribir.
 */
@Injectable()
export class ShopifyImportService {
  private readonly logger = new Logger(ShopifyImportService.name);
  /** Tiendas importándose ahora (una importación por tienda a la vez). */
  private readonly running = new Set<number>();

  constructor(
    private readonly connection: ShopifyConnectionService,
    private readonly shops: ShopsService,
    private readonly products: ProductsService,
    private readonly media: MediaService,
    private readonly stock: StockService,
    private readonly repo: ShopifyImportRepository,
    private readonly audit: AuditService,
    private readonly taxonomy: TaxonomyService,
    private readonly collections: CollectionsService,
    private readonly customerImporter: ShopifyCustomerImportService,
    private readonly segmentImporter: ShopifySegmentImportService,
  ) {}

  async importShop(tenant: TenantContext, userId: number | null, shopId: number): Promise<ShopifyImportResponse> {
    const shop = await this.shops.findAccessible(tenant, shopId);
    if (shop.status !== 'installed') throw new ConflictException('La tienda no está conectada a Shopify');
    if (this.running.has(shopId)) throw new ConflictException('Ya se está importando esta tienda: espera a que termine');
    this.running.add(shopId);
    const startedAt = new Date();
    try {
      const warnings: ShopifyImportWarning[] = [];
      const warn = (product: string | null, message: string) => {
        if (warnings.length < MAX_IMPORT_WARNINGS) warnings.push({ product, message });
      };

      const { locationIds, ...locations } = await this.importLocations(tenant, userId, shopId);
      const { imported: _imported, ...products } = await this.importProducts(tenant, userId, shopId, warn);
      // Después de los productos: cada colección se llena con los productos ya vinculados.
      const collections = await this.importCollections(tenant, userId, shopId);
      const adjusted = await this.importStock(tenant, userId, shopId, locationIds);
      // Clientes: si la app aún no tiene permiso (o acceso a los datos protegidos), se avisa sin perder lo demás.
      const customers = await this.customerImporter.importCustomers(tenant.tenantId, shopId).catch((error: unknown) => {
        warn(null, `No se pudieron traer los clientes: ${error instanceof Error ? error.message : 'error desconocido'}`);
        return null;
      });
      await this.segmentImporter.importSegments(tenant.tenantId, shopId).catch((error: unknown) => {
        warn(null, `No se pudieron traer los segmentos de clientes: ${error instanceof Error ? error.message : 'error desconocido'}`);
      });

      const result: ShopifyImportResponse = { locations, products, collections, stock: { adjusted }, customers, warnings };
      await this.audit.record({
        tenantId: tenant.tenantId,
        shopId,
        userId,
        source: 'SHOPIFY_SYNC',
        entityType: 'Shop',
        entityId: shopId,
        action: 'SHOPIFY_IMPORT',
        changes: { locations, products, collections, stock: { adjusted }, customers },
      });
      // La sincronización periódica sigue desde aquí (solo lo que cambie después).
      await this.repo.setCursor(tenant.tenantId, shopId, new Date(startedAt.getTime() - POLL_OVERLAP_MS));
      return result;
    } finally {
      this.running.delete(shopId);
    }
  }

  /**
   * "Traer de Shopify" desde la ficha: reemplaza el producto del ERP por el de la tienda (datos, variantes,
   * imágenes, colecciones y stock de las bodegas en espejo), sin esperar a la sincronización periódica.
   */
  async pullProduct(tenant: TenantContext, userId: number, shopId: number, productId: number): Promise<ShopifyProductPullResponse> {
    const shop = await this.shops.findAccessible(tenant, shopId);
    if (shop.status !== 'installed') throw new ConflictException('La tienda no está conectada a Shopify');
    if (this.running.has(shopId)) throw new ConflictException('Se está importando o sincronizando esta tienda: intenta en unos segundos');
    const gid = await this.repo.productGid(shopId, productId);
    if (!gid) throw new NotFoundException('El producto no está vinculado a esta tienda de Shopify');
    if (!(await this.products.forShopify(tenant.tenantId, productId))) throw new NotFoundException('Producto no encontrado');

    const warnings: ShopifyImportWarning[] = [];
    const warn = (product: string | null, message: string) => {
      if (warnings.length < MAX_IMPORT_WARNINGS) warnings.push({ product, message });
    };
    this.running.add(shopId);
    try {
      await this.importProduct(tenant, userId, shopId, gid, productId, warn);
      const adjusted = await this.importProductExtras(tenant, userId, shopId, gid, productId, { stock: true });
      await this.audit.record({
        tenantId: tenant.tenantId,
        shopId,
        userId,
        source: 'SHOPIFY_SYNC',
        entityType: 'Product',
        entityId: productId,
        action: 'SHOPIFY_PULL',
        changes: { stock: { adjusted } },
      });
      return { stock: { adjusted }, warnings };
    } finally {
      this.running.delete(shopId);
    }
  }

  /**
   * Sincronización periódica de una tienda: trae solo lo que cambió en Shopify desde `since` (productos,
   * colecciones y stock). Lo que el ERP aún no entregó a la tienda no se pisa. undefined si la tienda
   * se está importando ahora (se reintenta en la próxima vuelta).
   */
  async pollShop(tenantId: number, shopId: number, since: Date): Promise<ShopifyPollResult | undefined> {
    if (this.running.has(shopId)) return undefined;
    this.running.add(shopId);
    try {
      // Sin usuario: lo hace el sistema (en el kardex y la auditoría figura como Shopify).
      const tenant: TenantContext = { tenantId, slug: await this.repo.tenantSlug(tenantId), tenantUserId: 0, role: 'system', permissions: [], allowedShopIds: null };
      // Avisos (datos omitidos, productos que fallaron): al log; los fallos se cuentan aparte.
      const warn = (product: string | null, message: string) => {
        this.logger.warn(`Sincronización de la tienda ${shopId}: ${product ?? ''} ${message}`);
      };
      const products = await this.importProducts(tenant, null, shopId, warn, since);
      // Colecciones de los productos que cambiaron (agregar a una colección manual cambia el producto).
      for (const { gid, productId } of products.imported) {
        await this.importProductExtras(tenant, null, shopId, gid, productId, { stock: false });
      }
      const incomplete = await this.repo.hasIncompleteCollections(shopId);
      const collections = await this.importCollections(tenant, null, shopId, incomplete ? undefined : since);
      if (incomplete) await this.repo.markCollectionsRead(shopId);
      const locationIds = await this.repo.linkedLocations(tenantId, shopId);
      const stock = await this.importStock(tenant, null, shopId, locationIds, since);
      const customers = await this.customerImporter.importCustomers(tenantId, shopId, since).catch((error: unknown) => {
        this.logger.warn(`Sincronización de la tienda ${shopId}: no se pudieron traer los clientes: ${error instanceof Error ? error.message : 'error desconocido'}`);
        return null;
      });
      await this.segmentImporter.importSegments(tenantId, shopId).catch((error: unknown) => {
        this.logger.warn(`Sincronización de la tienda ${shopId}: no se pudieron traer los segmentos: ${error instanceof Error ? error.message : 'error desconocido'}`);
      });
      return {
        products: products.created + products.updated,
        collections: collections.created + collections.updated,
        stock,
        customers: customers ? customers.created + customers.updated : 0,
        failed: products.failed,
      };
    } finally {
      this.running.delete(shopId);
    }
  }

  // ---------- ubicaciones -> bodegas ----------

  /**
   * Cada ubicación activa de Shopify queda emparejada con una bodega: la ya vinculada, una bodega
   * con el mismo nombre que aún no esté vinculada, o una bodega nueva.
   */
  private async importLocations(tenant: TenantContext, userId: number | null, shopId: number) {
    const nodes = await this.paginate<ShopifyLocationNode>(tenant, shopId, LOCATIONS_QUERY, {}, (d) => (d as { locations: Page<ShopifyLocationNode> }).locations);
    const linked = await this.repo.linkedLocations(tenant.tenantId, shopId);
    const locationIds = new Map<string, number>();
    let created = 0;
    let linkedByName = 0;

    for (const node of nodes.filter((n) => n.isActive)) {
      await this.repo.transaction(async (tx) => {
        let locationId = linked.get(node.id);
        if (!locationId) {
          locationId = await this.repo.unlinkedLocationByName(tenant.tenantId, shopId, node.name, tx);
          if (locationId) linkedByName++;
        }
        if (!locationId) {
          const base = (slugify(node.name).toUpperCase() || 'SHOPIFY').slice(0, 40);
          const code = nextAvailableSlug(base, await this.repo.takenCodes(tenant.tenantId, base, tx));
          const a = node.address;
          const values = {
            code,
            name: node.name.slice(0, 255),
            // Ubicación de una app de logística = bodega de un tercero (3PL).
            type: node.isFulfillmentService ? '3pl' : 'warehouse',
            address1: a.address1?.slice(0, 255) ?? null,
            address2: a.address2?.slice(0, 255) ?? null,
            city: a.city?.slice(0, 100) ?? null,
            province: a.province?.slice(0, 100) ?? null,
            provinceCode: a.provinceCode?.slice(0, 10) ?? null,
            countryCode: a.countryCode && /^[A-Z]{2}$/.test(a.countryCode) ? a.countryCode : null,
            zip: a.zip?.slice(0, 20) ?? null,
            phone: a.phone?.slice(0, 50) ?? null,
          };
          locationId = await this.repo.insertLocation({ tenantId: tenant.tenantId, ...values }, tx);
          created++;
          await this.audit.record(
            {
              tenantId: tenant.tenantId,
              shopId,
              userId,
              source: 'SHOPIFY_SYNC',
              entityType: 'Location',
              entityId: locationId,
              action: 'CREATE',
              changes: { new: { code, name: values.name, shopifyGid: node.id } },
            },
            tx,
          );
        }
        await this.repo.upsertShopLocation(
          {
            tenantId: tenant.tenantId,
            shopId,
            locationId,
            shopifyGid: node.id,
            shopifyLegacyId: legacyId(node.id),
            shopifyName: node.name.slice(0, 255),
            isActive: node.isActive,
            fulfillsOnlineOrders: node.fulfillsOnlineOrders,
            hasActiveInventory: node.hasActiveInventory,
            fulfillmentServiceHandle: node.fulfillmentService?.handle.slice(0, 100) ?? null,
          },
          tx,
        );
        locationIds.set(node.id, locationId);
      });
    }
    return { total: locationIds.size, created, linked: linkedByName, locationIds };
  }

  // ---------- productos ----------

  private async importProducts(
    tenant: TenantContext,
    userId: number | null,
    shopId: number,
    warn: (product: string | null, message: string) => void,
    since?: Date,
  ): Promise<ShopifyImportResponse['products'] & { imported: { gid: string; productId: number }[] }> {
    const summaries = await this.paginate<ProductSummary>(
      tenant,
      shopId,
      PRODUCT_IDS_QUERY,
      { query: since ? updatedSince(since) : null },
      (d) => (d as { products: Page<ProductSummary> }).products,
    );
    const links = await this.repo.links(shopId, 'PRODUCT', summaries.map((p) => p.id));
    // Productos vigentes en el ERP -> su categoría actual.
    const active = await this.repo.activeProductCategories(tenant.tenantId, [...links.values()].map((l) => l.erpId));
    const known = await this.taxonomy.byIds(summaries.flatMap((s) => (s.category ? [s.category.id] : [])));
    // Con cambios del ERP aún sin entregar a la tienda: manda el ERP (se enviarán y Shopify quedará igual).
    const unsent = await this.repo.productsWithPendingPush(shopId, [...active.keys()]);
    const counts = { total: summaries.length, created: 0, updated: 0, unchanged: 0, failed: 0 };
    const imported: { gid: string; productId: number }[] = [];

    for (const summary of summaries) {
      const link = links.get(summary.id);
      const productId = link && active.has(link.erpId) ? link.erpId : undefined;
      // Sin cambios en Shopify desde la última importación (y sigue en el ERP): no se reescribe.
      if (productId && link?.shopifyUpdatedAt?.getTime() === new Date(summary.updatedAt).getTime()) {
        // Importado antes de existir las categorías: solo se completa la categoría (sin tocar lo demás).
        const category = summary.category?.id;
        if (category && known.has(category) && !active.get(productId)) {
          await this.repo.setProductCategory(tenant.tenantId, productId, category);
          counts.updated++;
        } else counts.unchanged++;
        continue;
      }
      if (productId && unsent.has(productId)) {
        counts.unchanged++;
        if (!since) warn(summary.title, 'Tiene cambios del ERP aún sin enviar a Shopify: se conservaron los del ERP');
        continue;
      }
      try {
        const savedId = await this.importProduct(tenant, userId, shopId, summary.id, productId, warn);
        imported.push({ gid: summary.id, productId: savedId });
        counts[productId ? 'updated' : 'created']++;
      } catch (error) {
        counts.failed++;
        const message = error instanceof HttpException ? error.message : 'Error inesperado al importar el producto';
        if (!(error instanceof HttpException)) this.logger.error(`Importación de ${summary.id} falló`, error instanceof Error ? error.stack : error);
        warn(summary.title, message);
      }
    }
    return { ...counts, imported };
  }

  private async importProduct(
    tenant: TenantContext,
    userId: number | null,
    shopId: number,
    gid: string,
    productId: number | undefined,
    warn: (product: string | null, message: string) => void,
  ): Promise<number> {
    const { product, variants } = await this.fetchProduct(tenant, shopId, gid);

    // Variantes del ERP que se conservan (vinculadas y aún vigentes en el producto).
    const current = productId ? await this.products.get(tenant, productId) : undefined;
    const kept = new Set(current?.variants.map((v) => v.id));
    const variantLinks = await this.repo.links(shopId, 'PRODUCT_VARIANT', variants.map((v) => v.id));
    const variantIds = new Map([...variantLinks].flatMap(([g, l]) => (kept.has(l.erpId) ? [[g, l.erpId] as const] : [])));

    const mediaIds = await this.importMedia(tenant, shopId, product, (m) => warn(product.title, m));
    const { input, warnings } = toProductInput(product, variants, variantIds, mediaIds);
    // Categoría de una versión de la taxonomía que el ERP aún no tiene: se importa sin ella (con aviso).
    if (input.categoryId && !(await this.taxonomy.byIds([input.categoryId])).has(input.categoryId)) {
      warnings.push('Su categoría de Shopify no está en la taxonomía cargada (npm run taxonomy:import): se importó sin categoría');
      input.categoryId = null;
    }
    for (const w of warnings) warn(product.title, w);

    const parsed = productInputSchema.safeParse(input);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new BadRequestException(`Datos no válidos (${issue.path.join('.') || 'producto'}): ${issue.message}`);
    }
    const options = { source: 'SHOPIFY_SYNC' as const, shopId };
    const save = (data: typeof parsed.data) =>
      productId ? this.products.update(tenant, userId, productId, data, options) : this.products.create(tenant, userId, data, options);

    let saved: ProductResponse;
    try {
      saved = await save(parsed.data);
    } catch (error) {
      // La URL de Shopify ya la usa otro producto del ERP: se importa con una generada desde el título.
      if (!(error instanceof ConflictException) || error.message !== HANDLE_TAKEN) throw error;
      warn(product.title, `La URL "${product.handle}" ya la usa otro producto: se generó otra`);
      saved = await save({ ...parsed.data, handle: null });
    }

    // Las variantes vuelven en el mismo orden en que se enviaron (posición).
    const ordered = [...variants].sort((a, b) => a.position - b.position);
    const linksToSave: LinkInput[] = [
      { resourceType: 'PRODUCT', erpId: saved.id, shopifyGid: product.id, shopifyUpdatedAt: new Date(product.updatedAt) },
      ...ordered.flatMap((v, i): LinkInput[] => [
        { resourceType: 'PRODUCT_VARIANT', erpId: saved.variants[i].id, shopifyGid: v.id },
        { resourceType: 'INVENTORY_ITEM', erpId: saved.variants[i].inventoryItemId, shopifyGid: v.inventoryItem.id },
      ]),
    ];
    await this.repo.transaction((tx) => this.repo.upsertLinks(tenant.tenantId, shopId, linksToSave, tx));
    return saved.id;
  }

  /**
   * Colecciones del producto (las vinculadas a la tienda) y, si se pide, su stock en las bodegas en espejo.
   * Una colección nueva en Shopify aún no importada se omite (la trae la importación o la sincronización).
   */
  private async importProductExtras(
    tenant: TenantContext,
    userId: number | null,
    shopId: number,
    gid: string,
    productId: number,
    options: { stock: boolean },
  ): Promise<number> {
    let after: string | null = null;
    let collectionGids: string[] = [];
    const levels: { itemGid: string; locationGid: string; available: number }[] = [];
    do {
      const data: ProductExtrasPayload = await this.connection.graphql<ProductExtrasPayload>(tenant.tenantId, shopId, PRODUCT_EXTRAS_QUERY, { id: gid, after });
      if (!data.product) return 0;
      if (!after) collectionGids = data.product.collections.nodes.map((c) => c.id);
      for (const v of data.product.variants.nodes) {
        for (const l of v.inventoryItem.inventoryLevels.nodes) {
          levels.push({ itemGid: v.inventoryItem.id, locationGid: l.location.id, available: l.quantities.find((q) => q.name === 'available')?.quantity ?? 0 });
        }
      }
      after = data.product.variants.pageInfo.hasNextPage ? data.product.variants.pageInfo.endCursor : null;
    } while (after);

    const collectionLinks = await this.repo.links(shopId, 'COLLECTION', collectionGids);
    const collectionIds = await this.repo.activeCollectionIds(tenant.tenantId, [...collectionLinks.values()].map((l) => l.erpId));
    await this.repo.transaction((tx) => this.repo.setProductShopCollections(tenant.tenantId, shopId, productId, [...collectionIds], tx));
    if (!options.stock) return 0;

    const locationIds = await this.repo.linkedLocations(tenant.tenantId, shopId);
    const items = await this.repo.links(shopId, 'INVENTORY_ITEM', [...new Set(levels.map((l) => l.itemGid))]);
    const entries = levels.flatMap((l) => {
      const item = items.get(l.itemGid);
      const locationId = locationIds.get(l.locationGid);
      return item && locationId ? [{ inventoryItemId: item.erpId, locationId, available: l.available }] : [];
    });
    return this.stock.syncFromShopify(tenant.tenantId, shopId, userId, await this.pullable(shopId, entries));
  }

  /**
   * Del stock leído en Shopify, el que puede reemplazar al del ERP: solo en bodegas en espejo (con porcentaje
   * o colchón Shopify muestra otra cifra) y solo si el ERP no tiene un envío de stock pendiente para ese ítem.
   */
  private async pullable<T extends { inventoryItemId: number; locationId: number }>(shopId: number, entries: T[]): Promise<T[]> {
    const mirror = await this.repo.mirrorLocationIds(shopId);
    const pending = await this.repo.itemsWithPendingStockPush(shopId, [...new Set(entries.map((e) => e.inventoryItemId))]);
    return entries.filter((e) => mirror.has(e.locationId) && !pending.has(e.inventoryItemId));
  }

  /** Producto con TODAS sus variantes (paginadas de 100 en 100). */
  private async fetchProduct(tenant: TenantContext, shopId: number, gid: string) {
    let after: string | null = null;
    let product: ShopifyProductNode | undefined;
    const variants: ShopifyVariantNode[] = [];
    do {
      const data: ProductPayload = await this.connection.graphql<ProductPayload>(tenant.tenantId, shopId, PRODUCT_QUERY, { id: gid, after });
      if (!data.product) throw new BadRequestException('El producto ya no existe en Shopify');
      product ??= data.product;
      variants.push(...data.product.variants.nodes);
      after = data.product.variants.pageInfo.hasNextPage ? data.product.variants.pageInfo.endCursor : null;
    } while (after);
    return { product: product!, variants };
  }

  /**
   * Copia al almacenamiento del ERP las imágenes del producto que aún no estén (vinculadas por GID).
   * Devuelve gid -> imagen del ERP. Una imagen que no se puede descargar se omite con un aviso.
   */
  private async importMedia(
    tenant: TenantContext,
    shopId: number,
    product: ShopifyProductNode,
    warn: (message: string) => void,
  ): Promise<Map<string, number>> {
    const images = product.media.nodes.filter((m): m is ShopifyMediaNode & { image: { url: string } } => m.mediaContentType === 'IMAGE' && !!m.image?.url);
    const skipped = product.media.nodes.length - images.length;
    if (skipped > 0) warn(`${skipped} archivo(s) multimedia que no son imágenes (o aún se procesan) no se importaron`);

    const links = await this.repo.links(shopId, 'MEDIA', images.map((m) => m.id));
    const stored = await this.repo.existingMediaIds(tenant.tenantId, [...links.values()].map((l) => l.erpId));
    const result = new Map<string, number>();
    const newLinks: LinkInput[] = [];
    for (const image of images) {
      const linked = links.get(image.id);
      if (linked && stored.has(linked.erpId)) {
        result.set(image.id, linked.erpId);
        continue;
      }
      try {
        const buffer = await downloadShopifyImage(image.image.url);
        const saved = await this.media.upload(tenant, { buffer, size: buffer.length }, filenameFromUrl(image.image.url));
        result.set(image.id, saved.id);
        newLinks.push({ resourceType: 'MEDIA', erpId: saved.id, shopifyGid: image.id, remoteUrl: image.image.url });
      } catch (error) {
        warn(`No se pudo copiar una imagen: ${error instanceof Error ? error.message : 'error desconocido'}`);
      }
    }
    // Dos imágenes idénticas en Shopify se guardan una vez en el ERP: se vincula solo la primera.
    const unique = [...new Map(newLinks.map((l) => [l.erpId, l])).values()];
    if (unique.length) await this.repo.transaction((tx) => this.repo.upsertLinks(tenant.tenantId, shopId, unique, tx));
    return result;
  }

  // ---------- colecciones ----------

  /**
   * Cada colección de la tienda queda emparejada con una del ERP (la ya vinculada, una con la misma URL
   * aún sin vincular, o una nueva), con sus datos, condiciones y exactamente los productos que tiene en
   * Shopify. Las que tienen cambios del ERP sin enviar (o se eliminaron en el ERP) se dejan como están.
   */
  private async importCollections(
    tenant: TenantContext,
    userId: number | null,
    shopId: number,
    since?: Date,
  ): Promise<ShopifyImportResponse['collections']> {
    const query = { query: since ? updatedSince(since) : null };
    const nodes = await this.paginate<{ id: string; updatedAt: string }>(
      tenant,
      shopId,
      COLLECTION_IDS_QUERY,
      query,
      (d) => (d as { collections: Page<{ id: string; updatedAt: string }> }).collections,
    );
    const links = await this.repo.links(shopId, 'COLLECTION', nodes.map((n) => n.id));
    const active = await this.repo.activeCollectionIds(tenant.tenantId, [...links.values()].map((l) => l.erpId));
    const unsent = await this.repo.collectionsWithPendingPush(shopId);
    const counts = { total: nodes.length, created: 0, updated: 0 };

    for (const { id: gid, updatedAt } of nodes) {
      const linked = links.get(gid);
      if (linked && unsent.has(linked.erpId)) continue;
      // Revisión periódica: es el mismo cambio que envió el ERP (Shopify puede seguir calculando sus productos).
      if (since && linked?.shopifyUpdatedAt && linked.shopifyUpdatedAt >= new Date(updatedAt)) continue;
      const { collection: node } = await this.connection.graphql<{ collection: ShopifyCollection | null }>(tenant.tenantId, shopId, COLLECTION_QUERY, { id: gid });
      if (!node) continue; // se eliminó mientras se importaba
      const sources = parseSources(node.sources);
      const items = await this.collectionItems(tenant, shopId, node, sources);
      const currentId = linked && active.has(linked.erpId) ? linked.erpId : undefined;
      const current = currentId ? await this.collections.forShopify(tenant.tenantId, currentId) : undefined;
      const imageMediaId = await this.collectionImage(tenant, node, current?.row.imageMediaId ?? null, linked?.remoteUrl ?? null);
      const values = {
        title: node.title.trim().slice(0, 255) || node.handle,
        descriptionHtml: sanitizeDescription(node.descriptionHtml),
        type: sources.shopifyManaged || sources.conditions.length > 0 ? ('SMART' as const) : ('MANUAL' as const),
        matchType: sources.matchType,
        shopifyManaged: sources.shopifyManaged,
        sortOrder: (COLLECTION_SORT_ORDERS as readonly string[]).includes(node.sortOrder) ? (node.sortOrder as CollectionSortOrder) : ('BEST_SELLING' as const),
        seoTitle: node.seo.title?.slice(0, 255) || null,
        seoDescription: node.seo.description || null,
        templateSuffix: node.templateSuffix?.slice(0, 100) || null,
        imageMediaId,
      };

      await this.repo.transaction(async (tx) => {
        let changed = true;
        let collectionId = currentId ?? (await this.repo.unlinkedCollectionByHandle(tenant.tenantId, shopId, node.handle, tx));
        if (collectionId) {
          changed =
            !current ||
            (Object.keys(values) as (keyof typeof values)[]).some((key) => values[key] !== current.row[key]) ||
            JSON.stringify(sources.conditions) !== JSON.stringify(current.conditions) ||
            items.some((i) => i.selected && !current.productIds.includes(i.productId));
          await this.repo.updateCollection(tenant.tenantId, collectionId, values, changed, tx);
          counts.updated++;
        } else {
          const base = slugify(node.handle) || slugify(node.title) || 'coleccion';
          const handle = nextAvailableSlug(base, await this.repo.takenCollectionHandles(tenant.tenantId, base, tx));
          collectionId = await this.repo.insertCollection({ tenantId: tenant.tenantId, handle, ...values }, tx);
          counts.created++;
          await this.audit.record(
            {
              tenantId: tenant.tenantId,
              shopId,
              userId,
              source: 'SHOPIFY_SYNC',
              entityType: 'Collection',
              entityId: collectionId,
              action: 'CREATE',
              changes: { new: { title: values.title, handle, type: values.type, shopifyGid: node.id } },
            },
            tx,
          );
        }
        if (imageMediaId) await this.repo.markCollectionImage(tenant.tenantId, shopId, collectionId, imageMediaId, tx);
        await this.repo.replaceCollectionRules(tenant.tenantId, collectionId, sources.conditions, tx);
        await this.repo.replaceCollectionProducts(tenant.tenantId, shopId, collectionId, items, tx);
        // Los de la tienda los dice Shopify; a los que solo están en el ERP se les aplican las condiciones aquí.
        if (changed) await this.collections.refreshCollection(tenant.tenantId, collectionId, await this.repo.productsOutsideShop(tenant.tenantId, shopId, tx), tx);
        await this.repo.upsertLinks(
          tenant.tenantId,
          shopId,
          [{ resourceType: 'COLLECTION', erpId: collectionId, shopifyGid: node.id, shopifyUpdatedAt: new Date(node.updatedAt), remoteUrl: node.image?.url }],
          tx,
        );
      });
    }
    return counts;
  }

  /** Productos del ERP que tiene la colección en Shopify, en su orden; `selected` = elegido a mano. */
  private async collectionItems(tenant: TenantContext, shopId: number, node: ShopifyCollection, sources: ParsedSources): Promise<{ productId: number; selected: boolean }[]> {
    const gids = node.products.nodes.map((p) => p.id);
    const nextPages = async (variables: Record<string, unknown>, query: string, first: PageInfo, pick: (data: unknown) => Page<string>) => {
      const result: string[] = [];
      for (let info = first; info.hasNextPage; ) {
        const page = pick(await this.connection.graphql(tenant.tenantId, shopId, query, { ...variables, after: info.endCursor }));
        result.push(...page.nodes);
        info = page.pageInfo;
      }
      return result;
    };
    gids.push(
      ...(await nextPages({ id: node.id }, COLLECTION_PRODUCTS_QUERY, node.products.pageInfo, (d) => {
        const page = (d as { collection: { products: ProductIdPage } | null }).collection?.products ?? EMPTY_PAGE;
        return { pageInfo: page.pageInfo, nodes: page.nodes.map((p) => p.id) };
      })),
    );

    // Con condiciones, los elegidos a mano son los de la fuente; sin ellas, todos.
    let selected: Set<string> | undefined;
    if (sources.shopifyManaged || sources.conditions.length > 0) {
      selected = new Set(sources.selections?.nodes.map((s) => s.product.id));
      type Selections = NonNullable<ParsedSources['selections']>;
      const rest = await nextPages({ id: sources.sourceId }, SOURCE_SELECTIONS_QUERY, sources.selections?.pageInfo ?? EMPTY_PAGE.pageInfo, (d) => {
        const page = (d as { node: { inclusion: { selections: Selections } } | null }).node?.inclusion.selections;
        return { pageInfo: page?.pageInfo ?? EMPTY_PAGE.pageInfo, nodes: page?.nodes.map((s) => s.product.id) ?? [] };
      });
      for (const id of rest) selected.add(id);
    }

    const links = await this.repo.links(shopId, 'PRODUCT', gids);
    const active = await this.repo.activeProductCategories(tenant.tenantId, [...links.values()].map((l) => l.erpId));
    return gids.flatMap((gid) => {
      const productId = links.get(gid)?.erpId;
      return productId && active.has(productId) ? [{ productId, selected: selected ? selected.has(gid) : true }] : [];
    });
  }

  /** Imagen de la colección: se copia solo si en Shopify es otra que la ya traída. Si no se puede, queda la que había. */
  private async collectionImage(tenant: TenantContext, node: ShopifyCollection, currentId: number | null, knownUrl: string | null): Promise<number | null> {
    if (!node.image) return null;
    if (currentId && node.image.url === knownUrl) return currentId;
    try {
      const buffer = await downloadShopifyImage(node.image.url);
      return (await this.media.upload(tenant, { buffer, size: buffer.length }, filenameFromUrl(node.image.url))).id;
    } catch (error) {
      this.logger.warn(`No se pudo copiar la imagen de la colección "${node.title}": ${error instanceof Error ? error.message : 'error desconocido'}`);
      return currentId;
    }
  }

  // ---------- stock ----------

  /**
   * Iguala el disponible de cada variante importada en cada bodega emparejada en espejo (con `since`, solo
   * los niveles que cambiaron en Shopify desde entonces).
   */
  private async importStock(
    tenant: TenantContext,
    userId: number | null,
    shopId: number,
    locationIds: Map<string, number>,
    since?: Date,
  ): Promise<number> {
    const levels: { itemGid: string; locationId: number; available: number }[] = [];
    const mirror = await this.repo.mirrorLocationIds(shopId);
    for (const [gid, locationId] of locationIds) {
      if (!mirror.has(locationId)) continue; // con porcentaje o colchón, la cifra de Shopify no es la del ERP
      const nodes = await this.paginate<{ item: { id: string }; quantities: { name: string; quantity: number }[] }>(
        tenant,
        shopId,
        LOCATION_LEVELS_QUERY,
        { id: gid, query: since ? updatedSince(since) : null },
        (d) => (d as { location: { inventoryLevels: Page<never> } | null }).location?.inventoryLevels ?? EMPTY_PAGE,
      );
      for (const n of nodes) {
        const available = n.quantities.find((q) => q.name === 'available')?.quantity ?? 0;
        levels.push({ itemGid: n.item.id, locationId, available });
      }
    }
    const items = await this.repo.links(shopId, 'INVENTORY_ITEM', [...new Set(levels.map((l) => l.itemGid))]);
    const entries = levels.flatMap((l) => {
      const item = items.get(l.itemGid);
      return item ? [{ inventoryItemId: item.erpId, locationId: l.locationId, available: l.available }] : [];
    });
    return this.stock.syncFromShopify(tenant.tenantId, shopId, userId, await this.pullable(shopId, entries));
  }

  // ---------- utilidades ----------

  /** Recorre todas las páginas de una conexión GraphQL. */
  private async paginate<T>(
    tenant: TenantContext,
    shopId: number,
    query: string,
    variables: Record<string, unknown>,
    pick: (data: unknown) => Page<T>,
  ): Promise<T[]> {
    const nodes: T[] = [];
    let after: string | null = null;
    do {
      const page = pick(await this.connection.graphql<unknown>(tenant.tenantId, shopId, query, { ...variables, after }));
      nodes.push(...page.nodes);
      after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
    } while (after);
    return nodes;
  }
}

type Page<T> = { pageInfo: PageInfo; nodes: T[] };
const EMPTY_PAGE: Page<never> = { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] };

/** Solo el CDN de Shopify (la URL viene de Shopify, pero se valida igual: evita SSRF). */
export function isShopifyCdnUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && (url.hostname === 'cdn.shopify.com' || url.hostname.endsWith('.cdn.shopify.com'));
  } catch {
    return false;
  }
}

/** "https://cdn.shopify.com/s/files/1/.../Main_b13a.jpg?v=1" -> "Main_b13a.jpg" (el nombre que muestra Shopify). */
export function filenameFromUrl(value: string): string | null {
  try {
    const last = new URL(value).pathname.split('/').pop();
    return last ? decodeURIComponent(last) : null;
  } catch {
    return null;
  }
}

async function downloadShopifyImage(url: string): Promise<Buffer> {
  if (!isShopifyCdnUrl(url)) throw new Error('la imagen no está en el CDN de Shopify');
  const res = await fetch(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS),
    headers: { Accept: 'image/webp,image/png,image/jpeg,image/gif' },
  });
  if (!res.ok) throw new Error(`Shopify respondió ${res.status}`);
  const declared = Number(res.headers.get('content-length') ?? 0);
  if (declared > MEDIA_MAX_BYTES) throw new Error('la imagen supera los 20 MB');
  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length > MEDIA_MAX_BYTES) throw new Error('la imagen supera los 20 MB');
  return buffer;
}
