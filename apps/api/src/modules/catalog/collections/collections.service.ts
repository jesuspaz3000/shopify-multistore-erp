import { BadRequestException, ConflictException, Injectable, NotFoundException, type OnModuleInit } from '@nestjs/common';
import {
  type CollectionCondition,
  type CollectionData,
  type CollectionListItem,
  type CollectionOption,
  type CollectionPreviewData,
  type CollectionProduct,
  type CollectionResponse,
  type CollectionShopSync,
  type CollectionsQuery,
  type Paginated,
  paginated,
  type PaginationQuery,
  type ProductStatus,
} from '@erp/contracts';
import type { Tx } from '../../../shared/database/database.module.js';
import { isUniqueViolation } from '../../../shared/database/pg-errors.js';
import type { TenantContext } from '../../../shared/http/request-context.js';
import { AuditService } from '../../audit/audit.service.js';
import { nextAvailableSlug, slugify } from '../../identity/slug.js';
import { StockService } from '../../inventory/stock/stock.service.js';
import { MediaService, mediaUrl } from '../media/media.service.js';
import { sanitizeDescription } from '../products/sanitize-description.js';
import { TenantCurrencyReader } from '../products/tenant-currency.reader.js';
import { trimDecimal } from '../products/trim-decimal.js';
import { ShopAccess } from '../shop-access.js';
import { TaxonomyService } from '../taxonomy/taxonomy.service.js';
import { type CollectionRow, CollectionsRepository } from './collections.repository.js';

const HANDLE_TAKEN = 'Ya existe una colección con esa URL';
const STALE = 'Otra persona modificó esta colección mientras la editabas. Recarga la página para ver sus cambios.';

/** Colección con todo lo necesario para enviarla a una tienda (`row.deletedAt` = hay que eliminarla allí). */
export type CollectionForShopify = { row: CollectionRow; conditions: CollectionCondition[]; productIds: number[] };

/** Colecciones de la empresa: manuales (productos elegidos) y automáticas (condiciones, más los elegidos). */
@Injectable()
export class CollectionsService implements OnModuleInit {
  constructor(
    private readonly repo: CollectionsRepository,
    private readonly audit: AuditService,
    private readonly media: MediaService,
    private readonly taxonomy: TaxonomyService,
    private readonly currency: TenantCurrencyReader,
    private readonly shopAccess: ShopAccess,
    private readonly stock: StockService,
  ) {}

  onModuleInit() {
    // Condición "existencias": al moverse el stock se vuelven a evaluar los productos afectados.
    this.stock.onStockChanged(async (tenantId, itemIds, tx) => {
      const affected = await this.repo.evaluable(tenantId, 'VARIANT_INVENTORY', tx);
      if (affected.length === 0) return;
      const productIds = await this.repo.productIdsOfItems(tenantId, itemIds, tx);
      for (const collection of affected) await this.repo.reevaluate(tenantId, collection, productIds, tx);
    });
  }

  options(tenant: TenantContext): Promise<CollectionOption[]> {
    return this.repo.options(tenant.tenantId);
  }

  async list(tenant: TenantContext, query: CollectionsQuery): Promise<Paginated<CollectionListItem>> {
    const shopId = await this.shopAccess.resolve(tenant, query.shop);
    const { items, total } = await this.repo.listPage(tenant.tenantId, query, shopId);
    const ids = items.map((c) => c.id);
    const [rules, counts, shops, currency] = await Promise.all([
      this.repo.rulesOf(tenant.tenantId, ids),
      this.repo.productCounts(tenant.tenantId, ids),
      this.repo.shopsOf(tenant.tenantId, ids, tenant.allowedShopIds),
      this.currency.of(tenant.tenantId),
    ]);
    const names = await this.categoryNames([...rules.values()].flat());
    return paginated(
      items.map((c) => ({
        ...toOption(c),
        ...toRules(c, rules.get(c.id)!, names),
        imageUrl: c.imageMediaId ? mediaUrl(tenant.slug, c.imageMediaId) : null,
        productsCount: counts.get(c.id) ?? 0,
        shops: shops.filter((s) => s.collectionId === c.id).map((s) => ({ id: s.shopId, name: s.shopName })),
        currency,
        updatedAt: c.updatedAt.toISOString(),
      })),
      total,
      query,
    );
  }

  async get(tenant: TenantContext, id: number): Promise<CollectionResponse> {
    return this.detail(tenant, await this.findOrFail(tenant, id));
  }

  /** Productos que entrarían con esas condiciones y elegidos (antes de guardar). */
  async preview(tenant: TenantContext, input: CollectionPreviewData): Promise<Paginated<CollectionProduct>> {
    const { items, total } = await this.repo.preview(tenant.tenantId, input);
    return paginated(await this.cards(tenant, items), total, input);
  }

  /** Productos guardados de la colección. */
  async products(tenant: TenantContext, id: number, query: PaginationQuery): Promise<Paginated<CollectionProduct>> {
    const row = await this.findOrFail(tenant, id);
    const { items, total } = await this.repo.productsPage(tenant.tenantId, row, query.page, query.pageSize);
    return paginated(await this.cards(tenant, items), total, query);
  }

  async create(tenant: TenantContext, userId: number, input: CollectionData): Promise<CollectionResponse> {
    await this.assertShops(tenant, input.shopIds);
    const row = await this.guard(() =>
      this.repo.transaction(async (tx) => {
        let handle: string;
        if (input.handle) {
          await this.assertHandleFree(tenant, input.handle, tx);
          handle = input.handle;
        } else {
          const base = slugify(input.title) || 'coleccion';
          handle = nextAvailableSlug(base, await this.repo.takenHandles(tenant.tenantId, base, tx));
        }
        await this.assertReferences(tenant, input, tx);
        const created = await this.repo.insert({ tenantId: tenant.tenantId, handle, ...columns(input), ...membershipColumns(input) }, tx);
        await this.repo.replaceRules(tenant.tenantId, created.id, input.conditions, tx);
        await this.repo.replaceProducts(tenant.tenantId, created.id, input.productIds, input, tx);
        await this.record(tx, tenant, userId, created.id, 'CREATE', { new: summary(input, handle) });
        if (input.shopIds.length > 0) await this.repo.enqueueShopifyPush(tenant.tenantId, [created.id], input.shopIds, tx);
        return created;
      }),
    );
    return this.detail(tenant, row);
  }

  /** Guarda la colección completa y la envía a sus tiendas. */
  async update(tenant: TenantContext, userId: number, id: number, input: CollectionData): Promise<CollectionResponse> {
    const current = await this.findOrFail(tenant, id);
    if (input.version !== undefined && input.version !== current.version) throw new ConflictException(STALE);
    await this.assertShops(tenant, input.shopIds);
    // Los productos de una colección que decide Shopify no se editan aquí (se guarda el resto).
    const editable = !current.shopifyManaged;
    const row = await this.guard(() =>
      this.repo.transaction(async (tx) => {
        // Renombrar no cambia la URL; solo cambia si se edita a mano.
        const newHandle = input.handle && input.handle !== current.handle ? input.handle : undefined;
        if (newHandle) await this.assertHandleFree(tenant, newHandle, tx);
        await this.assertReferences(tenant, editable ? input : { ...input, conditions: [], productIds: [] }, tx);
        const values = { ...columns(input), ...(newHandle ? { handle: newHandle } : {}), ...(editable ? membershipColumns(input) : {}) };
        const updated = await this.repo.update(tenant.tenantId, id, input.version, values, tx);
        if (!updated) throw new ConflictException(STALE);
        if (editable) {
          await this.repo.replaceRules(tenant.tenantId, id, input.conditions, tx);
          await this.repo.replaceProducts(tenant.tenantId, id, input.productIds, input, tx);
        }
        await this.record(tx, tenant, userId, id, 'UPDATE', {
          old: { title: current.title, handle: current.handle },
          new: summary(input, updated.handle),
        });
        await this.repo.enqueueShopifyPush(tenant.tenantId, [id], input.shopIds, tx);
        return updated;
      }),
    );
    return this.detail(tenant, row);
  }

  /** Elimina las colecciones (no sus productos), también en las tiendas Shopify donde están. */
  async remove(tenant: TenantContext, userId: number, ids: number[]): Promise<{ affected: number }> {
    return this.repo.transaction(async (tx) => {
      const removed = await this.repo.softDelete(tenant.tenantId, ids, tx);
      for (const { id, ...old } of removed) await this.record(tx, tenant, userId, id, 'DELETE', { old });
      await this.repo.enqueueShopifyPush(
        tenant.tenantId,
        removed.map((c) => c.id),
        [],
        tx,
      );
      return { affected: removed.length };
    });
  }

  /** Vuelve a poner en cola el envío a sus tiendas (ej. tras un error). */
  async retryShopifyPush(tenant: TenantContext, id: number): Promise<{ queued: number }> {
    await this.findOrFail(tenant, id);
    return { queued: await this.repo.transaction((tx) => this.repo.enqueueShopifyPush(tenant.tenantId, [id], [], tx)) };
  }

  // ---------- para otros módulos ----------

  /** Asigna las colecciones manuales del producto (rechaza las ajenas y las automáticas). */
  async setProductCollections(tenantId: number, productId: number, ids: number[], tx: Tx): Promise<void> {
    const found = await this.repo.byIds(tenantId, ids, tx);
    if (found.length !== ids.length) throw new BadRequestException('Alguna colección no existe (recarga la página)');
    const smart = found.find((c) => c.type === 'SMART');
    if (smart) throw new BadRequestException(`"${smart.title}" es automática: los productos entran según sus condiciones`);
    await this.repo.setManual(tenantId, productId, ids, tx);
  }

  ofProduct(tenantId: number, productId: number): Promise<CollectionOption[]> {
    return this.repo.ofProduct(tenantId, productId);
  }

  /** Tras cambiar productos: entran o salen de las colecciones automáticas según sus condiciones. */
  async refreshProducts(tenantId: number, productIds: number[], tx: Tx): Promise<void> {
    if (productIds.length === 0) return;
    for (const collection of await this.repo.evaluable(tenantId, undefined, tx)) await this.repo.reevaluate(tenantId, collection, productIds, tx);
  }

  /** Lo mismo para una sola colección (ej. cambió en Shopify). */
  async refreshCollection(tenantId: number, id: number, productIds: number[], tx: Tx): Promise<void> {
    if (productIds.length === 0) return;
    const collection = (await this.repo.evaluable(tenantId, undefined, tx)).find((c) => c.id === id);
    // Sin condiciones que evaluar (ahora es manual o la decide Shopify) salen los que habían entrado por ellas.
    await this.repo.reevaluate(tenantId, collection ?? { id, matchType: 'ALL', conditions: [] }, productIds, tx);
  }

  /** Estado actual para enviarlo a Shopify (también si se eliminó); undefined si no existe. */
  async forShopify(tenantId: number, id: number): Promise<CollectionForShopify | undefined> {
    const row = await this.repo.findById(tenantId, id, { deleted: true });
    if (!row) return undefined;
    const [rules, productIds] = await Promise.all([this.repo.rulesOf(tenantId, [id]), this.repo.selectedIds(tenantId, id)]);
    return { row, conditions: rules.get(id)!, productIds };
  }

  // ---------- internos ----------

  private async findOrFail(tenant: TenantContext, id: number): Promise<CollectionRow> {
    const row = await this.repo.findById(tenant.tenantId, id);
    if (!row) throw new NotFoundException('Colección no encontrada');
    return row;
  }

  private async assertHandleFree(tenant: TenantContext, handle: string, tx: Tx) {
    if ((await this.repo.takenHandles(tenant.tenantId, handle, tx)).has(handle)) throw new ConflictException(HANDLE_TAKEN);
  }

  /** Tiendas elegidas: de la empresa, conectadas a Shopify y visibles para el usuario. */
  private async assertShops(tenant: TenantContext, shopIds: number[]) {
    const connected = await this.repo.connectedShopIds(tenant.tenantId, shopIds);
    const allowed = connected.filter((id) => !tenant.allowedShopIds || tenant.allowedShopIds.includes(id));
    if (allowed.length !== shopIds.length) throw new BadRequestException('Alguna tienda no existe o no está conectada a Shopify');
  }

  /** La imagen, los productos elegidos y las categorías de las condiciones deben existir. */
  private async assertReferences(tenant: TenantContext, input: Pick<CollectionData, 'imageId' | 'productIds' | 'conditions'>, tx: Tx) {
    if (input.imageId && !(await this.media.exists(tenant.tenantId, input.imageId))) throw new BadRequestException('La imagen no existe (vuelve a subirla)');
    if ((await this.repo.activeProducts(tenant.tenantId, input.productIds, tx)) !== input.productIds.length) {
      throw new BadRequestException('Algún producto elegido ya no existe (recarga la página)');
    }
    const categories = categoriesOf(input.conditions);
    const known = await this.taxonomy.byIds(categories);
    if (categories.some((id) => !known.has(id))) throw new BadRequestException('Una categoría de las condiciones no existe en la taxonomía de Shopify');
  }

  private async categoryNames(conditions: CollectionCondition[]): Promise<Record<string, string>> {
    const found = await this.taxonomy.byIds(categoriesOf(conditions));
    return Object.fromEntries([...found].map(([id, c]) => [id, c.name]));
  }

  private async cards(tenant: TenantContext, items: Awaited<ReturnType<CollectionsRepository['preview']>>['items']): Promise<CollectionProduct[]> {
    const currency = await this.currency.of(tenant.tenantId);
    return items.map(({ featuredMediaId, ...p }) => ({
      ...p,
      status: p.status as ProductStatus,
      imageUrl: featuredMediaId ? mediaUrl(tenant.slug, featuredMediaId) : null,
      minPrice: p.minPrice ? trimDecimal(p.minPrice) : null,
      maxPrice: p.maxPrice ? trimDecimal(p.maxPrice) : null,
      currency,
    }));
  }

  private async detail(tenant: TenantContext, row: CollectionRow): Promise<CollectionResponse> {
    const [rules, productIds, counts, shops, image, currency] = await Promise.all([
      this.repo.rulesOf(tenant.tenantId, [row.id]),
      this.repo.selectedIds(tenant.tenantId, row.id),
      this.repo.productCounts(tenant.tenantId, [row.id]),
      this.repo.shopsOf(tenant.tenantId, [row.id], tenant.allowedShopIds),
      row.imageMediaId ? this.media.get(tenant, row.imageMediaId) : null,
      this.currency.of(tenant.tenantId),
    ]);
    const conditions = rules.get(row.id)!;
    return {
      ...toOption(row),
      ...toRules(row, conditions, await this.categoryNames(conditions)),
      description: row.descriptionHtml,
      image,
      sortOrder: row.sortOrder ?? 'BEST_SELLING',
      productIds,
      productsCount: counts.get(row.id) ?? 0,
      seoTitle: row.seoTitle,
      seoDescription: row.seoDescription,
      shopify: shops.map((s): CollectionShopSync => ({
        shopId: s.shopId,
        shopName: s.shopName,
        // Sin envío = llegó de Shopify y no se cambió en el ERP.
        status: !s.status ? 'done' : s.status === 'processing' ? 'pending' : s.status,
        message: s.lastError,
        pushedAt: s.pushedAt?.toISOString() ?? null,
      })),
      currency,
      version: row.version,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private async guard<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      if (isUniqueViolation(error, 'collections_tenant_handle_uq')) {
        throw new ConflictException('Se creó otra colección con la misma URL al mismo tiempo. Intenta nuevamente.');
      }
      throw error;
    }
  }

  private record(tx: Tx, tenant: TenantContext, userId: number, entityId: number, action: 'CREATE' | 'UPDATE' | 'DELETE', changes: Record<string, unknown>) {
    return this.audit.record({ tenantId: tenant.tenantId, userId, source: 'ERP_USER', entityType: 'Collection', entityId, action, changes }, tx);
  }
}

const categoriesOf = (conditions: CollectionCondition[]) => conditions.flatMap((c) => (c.field === 'PRODUCT_CATEGORY' ? c.values : []));

const toOption = ({ id, title, handle, type }: CollectionRow): CollectionOption => ({ id, title, handle, type });

function toRules(row: CollectionRow, conditions: CollectionCondition[], names: Record<string, string>) {
  const used = new Set(categoriesOf(conditions));
  return {
    matchType: row.matchType,
    conditions,
    categoryNames: Object.fromEntries(Object.entries(names).filter(([id]) => used.has(id))),
    shopifyManaged: row.shopifyManaged,
  };
}

const columns = (input: CollectionData) => ({
  title: input.title,
  descriptionHtml: sanitizeDescription(input.description),
  imageMediaId: input.imageId,
  sortOrder: input.sortOrder,
  seoTitle: input.seoTitle,
  seoDescription: input.seoDescription,
});

const membershipColumns = (input: CollectionData) => ({
  type: input.conditions.length > 0 ? ('SMART' as const) : ('MANUAL' as const),
  matchType: input.matchType,
});

const summary = (input: CollectionData, handle: string) => ({
  title: input.title,
  handle,
  matchType: input.matchType,
  conditions: input.conditions.map((c) => `${c.field} ${c.relation} ${c.values.join(', ')}`.trim()),
  products: input.productIds.length,
  shopIds: input.shopIds,
});
