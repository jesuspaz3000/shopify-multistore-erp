import type { CollectionCondition } from '@erp/contracts';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, isNull, like, notInArray, or, sql } from 'drizzle-orm';
import { DB, type Database, type Tx } from '../../../shared/database/database.module.js';
import { collectionRules, collections, media, productCollections, products } from '../../catalog/infrastructure/persistence/catalog.schema.js';
import { locations, shopLocations } from '../../inventory/infrastructure/persistence/inventory.schema.js';
import { tenants } from '../../identity/identity.schema.js';
import {
  type ShopifyPollResult,
  type ShopifyResourceType,
  shopifyCollectionPushes,
  shopifyProductPushes,
  shopifyResourceLinks,
  shopifyStockPushes,
  shopifySyncStates,
} from '../../sync/infrastructure/persistence/sync.schema.js';

type Executor = Database | Tx;

export type LinkInput = { resourceType: ShopifyResourceType; erpId: number; shopifyGid: string; shopifyUpdatedAt?: Date; remoteUrl?: string };

/** Consultas de la importación: vínculos ERP <-> Shopify y emparejamiento de ubicaciones con bodegas. */
@Injectable()
export class ShopifyImportRepository {
  constructor(@Inject(DB) private readonly db: Database) {}

  transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.db.transaction(fn);
  }

  /** Vínculos de la tienda por GID: gid -> { erpId, shopifyUpdatedAt }. */
  async links(shopId: number, resourceType: ShopifyResourceType, gids: string[], tx: Executor = this.db) {
    const result = new Map<string, { erpId: number; shopifyUpdatedAt: Date | null; remoteUrl: string | null }>();
    if (gids.length === 0) return result;
    const rows = await tx
      .select({ gid: shopifyResourceLinks.shopifyGid, erpId: shopifyResourceLinks.erpId, shopifyUpdatedAt: shopifyResourceLinks.shopifyUpdatedAt, remoteUrl: shopifyResourceLinks.remoteUrl })
      .from(shopifyResourceLinks)
      .where(
        and(
          eq(shopifyResourceLinks.shopId, shopId),
          eq(shopifyResourceLinks.resourceType, resourceType),
          inArray(shopifyResourceLinks.shopifyGid, gids),
          isNull(shopifyResourceLinks.unlinkedAt),
        ),
      );
    for (const r of rows) result.set(r.gid, { erpId: r.erpId, shopifyUpdatedAt: r.shopifyUpdatedAt, remoteUrl: r.remoteUrl });
    return result;
  }

  /**
   * Crea o actualiza vínculos. Una entidad ERP tiene un solo recurso por tienda: si ya estaba
   * vinculada con otro GID (ej. el producto se recreó en Shopify), el vínculo viejo se reemplaza.
   */
  async upsertLinks(tenantId: number, shopId: number, links: LinkInput[], tx: Tx): Promise<void> {
    const now = new Date();
    for (const link of links) {
      await tx
        .delete(shopifyResourceLinks)
        .where(
          and(
            eq(shopifyResourceLinks.shopId, shopId),
            eq(shopifyResourceLinks.resourceType, link.resourceType),
            eq(shopifyResourceLinks.erpId, link.erpId),
            sql`${shopifyResourceLinks.shopifyGid} <> ${link.shopifyGid}`,
          ),
        );
      const values = {
        resourceType: link.resourceType,
        erpId: link.erpId,
        shopifyUpdatedAt: link.shopifyUpdatedAt ?? null,
        remoteUrl: link.remoteUrl?.slice(0, 1000) ?? null,
        syncStatus: 'synced',
        syncedAt: now,
        lastError: null,
        unlinkedAt: null,
      };
      await tx
        .insert(shopifyResourceLinks)
        .values({ tenantId, shopId, shopifyGid: link.shopifyGid, ...values })
        .onConflictDoUpdate({ target: [shopifyResourceLinks.shopId, shopifyResourceLinks.shopifyGid], set: values });
    }
  }

  /** Productos vigentes de la empresa entre los indicados -> su categoría (GID o null). */
  async activeProductCategories(tenantId: number, ids: number[], tx: Executor = this.db): Promise<Map<number, string | null>> {
    if (ids.length === 0) return new Map();
    const rows = await tx
      .select({ id: products.id, categoryGid: products.categoryGid })
      .from(products)
      .where(and(eq(products.tenantId, tenantId), inArray(products.id, ids), isNull(products.deletedAt)));
    return new Map(rows.map((r) => [r.id, r.categoryGid]));
  }

  /** Completa la categoría de un producto (sin tocar sus demás datos; sube la versión). */
  async setProductCategory(tenantId: number, productId: number, categoryGid: string, tx: Executor = this.db): Promise<void> {
    await tx
      .update(products)
      .set({ categoryGid, version: sql`${products.version} + 1` })
      .where(and(eq(products.tenantId, tenantId), eq(products.id, productId)));
  }

  /** De las imágenes indicadas, las que siguen guardadas en la empresa. */
  async existingMediaIds(tenantId: number, ids: number[], tx: Executor = this.db): Promise<Set<number>> {
    if (ids.length === 0) return new Set();
    const rows = await tx
      .select({ id: media.id })
      .from(media)
      .where(and(eq(media.tenantId, tenantId), inArray(media.id, ids)));
    return new Set(rows.map((r) => r.id));
  }

  /** Ubicaciones de Shopify ya emparejadas con una bodega vigente: gid -> bodega. */
  async linkedLocations(tenantId: number, shopId: number, tx: Executor = this.db): Promise<Map<string, number>> {
    const rows = await tx
      .select({ gid: shopLocations.shopifyGid, locationId: shopLocations.locationId })
      .from(shopLocations)
      .innerJoin(locations, eq(locations.id, shopLocations.locationId))
      .where(and(eq(shopLocations.tenantId, tenantId), eq(shopLocations.shopId, shopId), isNull(locations.deletedAt)));
    return new Map(rows.flatMap((r) => (r.gid ? [[r.gid, r.locationId] as const] : [])));
  }

  /** Bodega vigente con ese nombre (sin distinguir mayúsculas) que aún no abastece a la tienda con otra ubicación. */
  async unlinkedLocationByName(tenantId: number, shopId: number, name: string, tx: Executor = this.db) {
    const linked = tx
      .select({ id: shopLocations.locationId })
      .from(shopLocations)
      .where(and(eq(shopLocations.shopId, shopId), sql`${shopLocations.shopifyGid} is not null`));
    const [row] = await tx
      .select({ id: locations.id })
      .from(locations)
      .where(
        and(
          eq(locations.tenantId, tenantId),
          isNull(locations.deletedAt),
          sql`lower(${locations.name}) = lower(${name})`,
          notInArray(locations.id, linked),
        ),
      )
      .limit(1);
    return row?.id;
  }

  /** Códigos de bodegas vigentes que empiezan como `base`. */
  async takenCodes(tenantId: number, base: string, tx: Executor = this.db): Promise<Set<string>> {
    const rows = await tx
      .select({ code: locations.code })
      .from(locations)
      .where(and(eq(locations.tenantId, tenantId), isNull(locations.deletedAt), or(eq(locations.code, base), like(locations.code, `${base}-%`))));
    return new Set(rows.map((r) => r.code));
  }

  async insertLocation(values: typeof locations.$inferInsert, tx: Tx): Promise<number> {
    const [row] = await tx.insert(locations).values(values).returning({ id: locations.id });
    return row.id;
  }

  /** Bodega <-> ubicación de Shopify (con sus datos de Shopify). Conserva la regla de stock si ya existía. */
  async upsertShopLocation(
    values: Pick<
      typeof shopLocations.$inferInsert,
      'tenantId' | 'shopId' | 'locationId' | 'shopifyGid' | 'shopifyLegacyId' | 'shopifyName' | 'isActive' | 'fulfillsOnlineOrders' | 'hasActiveInventory' | 'fulfillmentServiceHandle'
    >,
    tx: Tx,
  ): Promise<void> {
    const { tenantId: _t, shopId: _s, locationId: _l, ...shopify } = values;
    await tx
      .insert(shopLocations)
      .values({ ...values, shopifyUpdatedAt: new Date() })
      .onConflictDoUpdate({ target: [shopLocations.shopId, shopLocations.locationId], set: { ...shopify, shopifyUpdatedAt: new Date() } });
  }

  // ---------- colecciones ----------

  /** De las colecciones indicadas, las vigentes de la empresa. */
  async activeCollectionIds(tenantId: number, ids: number[], tx: Executor = this.db): Promise<Set<number>> {
    if (ids.length === 0) return new Set();
    const rows = await tx
      .select({ id: collections.id })
      .from(collections)
      .where(and(eq(collections.tenantId, tenantId), inArray(collections.id, ids), isNull(collections.deletedAt)));
    return new Set(rows.map((r) => r.id));
  }

  /** Colección vigente con esa URL que aún no está vinculada a la tienda (para no duplicarla). */
  async unlinkedCollectionByHandle(tenantId: number, shopId: number, handle: string, tx: Executor = this.db) {
    const linked = tx
      .select({ id: shopifyResourceLinks.erpId })
      .from(shopifyResourceLinks)
      .where(and(eq(shopifyResourceLinks.shopId, shopId), eq(shopifyResourceLinks.resourceType, 'COLLECTION'), isNull(shopifyResourceLinks.unlinkedAt)));
    const [row] = await tx
      .select({ id: collections.id })
      .from(collections)
      .where(and(eq(collections.tenantId, tenantId), isNull(collections.deletedAt), eq(collections.handle, handle), notInArray(collections.id, linked)))
      .limit(1);
    return row?.id;
  }

  async takenCollectionHandles(tenantId: number, base: string, tx: Executor = this.db): Promise<Set<string>> {
    const rows = await tx
      .select({ handle: collections.handle })
      .from(collections)
      .where(and(eq(collections.tenantId, tenantId), isNull(collections.deletedAt), or(eq(collections.handle, base), like(collections.handle, `${base}-%`))));
    return new Set(rows.map((r) => r.handle));
  }

  async insertCollection(values: typeof collections.$inferInsert, tx: Tx): Promise<number> {
    const [row] = await tx.insert(collections).values(values).returning({ id: collections.id });
    return row.id;
  }

  /** `changed`: sube la versión (quien la tenga abierta en el ERP debe recargar); si llegó igual, no. */
  async updateCollection(tenantId: number, id: number, values: Partial<typeof collections.$inferInsert>, changed: boolean, tx: Tx): Promise<void> {
    if (!changed) return;
    await tx
      .update(collections)
      .set({ ...values, version: sql`${collections.version} + 1` })
      .where(and(eq(collections.tenantId, tenantId), eq(collections.id, id)));
  }

  /** Condiciones de la colección (reemplaza las que tenía). */
  async replaceCollectionRules(tenantId: number, collectionId: number, conditions: CollectionCondition[], tx: Tx): Promise<void> {
    await tx.delete(collectionRules).where(and(eq(collectionRules.tenantId, tenantId), eq(collectionRules.collectionId, collectionId)));
    if (conditions.length > 0) {
      await tx.insert(collectionRules).values(conditions.map((c, i) => ({ tenantId, collectionId, position: i + 1, ...c })));
    }
  }

  /**
   * Iguala la colección a Shopify en los productos de ESTA tienda: quita los vinculados a la tienda que ya
   * no están y deja los indicados, en su orden. Los que no están en la tienda (solo ERP u otra tienda) no se tocan.
   */
  async replaceCollectionProducts(tenantId: number, shopId: number, collectionId: number, items: { productId: number; selected: boolean }[], tx: Tx): Promise<void> {
    await tx
      .delete(productCollections)
      .where(
        and(
          eq(productCollections.tenantId, tenantId),
          eq(productCollections.collectionId, collectionId),
          inArray(productCollections.productId, this.linkedIds(shopId, 'PRODUCT', tx)),
        ),
      );
    for (let i = 0; i < items.length; i += 1000) {
      await tx
        .insert(productCollections)
        .values(items.slice(i, i + 1000).map((item, j) => ({ tenantId, collectionId, position: i + j + 1, ...item })))
        .onConflictDoNothing();
    }
  }

  /** Imagen de la colección que la tienda ya tiene: al enviar la colección no se vuelve a subir. */
  async markCollectionImage(tenantId: number, shopId: number, collectionId: number, imageMediaId: number, tx: Tx): Promise<void> {
    await tx
      .insert(shopifyCollectionPushes)
      .values({ tenantId, shopId, collectionId, imageMediaId, status: 'done' })
      .onConflictDoUpdate({ target: [shopifyCollectionPushes.shopId, shopifyCollectionPushes.collectionId], set: { imageMediaId } });
  }

  /** Productos vigentes del ERP que no están en la tienda. */
  async productsOutsideShop(tenantId: number, shopId: number, tx: Tx): Promise<number[]> {
    const rows = await tx
      .select({ id: products.id })
      .from(products)
      .where(and(eq(products.tenantId, tenantId), isNull(products.deletedAt), notInArray(products.id, this.linkedIds(shopId, 'PRODUCT', tx))));
    return rows.map((r) => r.id);
  }

  private linkedIds(shopId: number, type: ShopifyResourceType, tx: Executor) {
    return tx
      .select({ id: shopifyResourceLinks.erpId })
      .from(shopifyResourceLinks)
      .where(and(eq(shopifyResourceLinks.shopId, shopId), eq(shopifyResourceLinks.resourceType, type), isNull(shopifyResourceLinks.unlinkedAt)));
  }

  /** Colecciones con cambios del ERP aún no entregados a la tienda (también las eliminadas en el ERP): no se pisan. */
  async collectionsWithPendingPush(shopId: number, tx: Executor = this.db): Promise<Set<number>> {
    const rows = await tx
      .select({ id: shopifyCollectionPushes.collectionId })
      .from(shopifyCollectionPushes)
      .where(and(eq(shopifyCollectionPushes.shopId, shopId), inArray(shopifyCollectionPushes.status, ['pending', 'processing', 'error'])));
    return new Set(rows.map((r) => r.id));
  }

  /** ¿Hay colecciones importadas antes de que el ERP guardara SEO, orden, imagen y condiciones? Se releen todas una vez. */
  async hasIncompleteCollections(shopId: number): Promise<boolean> {
    const [row] = await this.db
      .select({ id: shopifyResourceLinks.id })
      .from(shopifyResourceLinks)
      .where(and(this.isLinkedCollection(shopId), isNull(shopifyResourceLinks.shopifyUpdatedAt)))
      .limit(1);
    return !!row;
  }

  /** Las que no se pudieron completar (ya no están en Shopify o tienen cambios sin enviar) no se buscan más. */
  async markCollectionsRead(shopId: number): Promise<void> {
    await this.db
      .update(shopifyResourceLinks)
      .set({ shopifyUpdatedAt: new Date(0) })
      .where(and(this.isLinkedCollection(shopId), isNull(shopifyResourceLinks.shopifyUpdatedAt)));
  }

  private isLinkedCollection(shopId: number) {
    return and(eq(shopifyResourceLinks.shopId, shopId), eq(shopifyResourceLinks.resourceType, 'COLLECTION'), isNull(shopifyResourceLinks.unlinkedAt));
  }

  // ---------- un producto / protecciones ----------

  /** GID del producto en la tienda (undefined si no está vinculado). */
  async productGid(shopId: number, productId: number, tx: Executor = this.db): Promise<string | undefined> {
    const [row] = await tx
      .select({ gid: shopifyResourceLinks.shopifyGid })
      .from(shopifyResourceLinks)
      .where(
        and(
          eq(shopifyResourceLinks.shopId, shopId),
          eq(shopifyResourceLinks.resourceType, 'PRODUCT'),
          eq(shopifyResourceLinks.erpId, productId),
          isNull(shopifyResourceLinks.unlinkedAt),
        ),
      )
      .limit(1);
    return row?.gid;
  }

  /** Productos con cambios del ERP aún no entregados a la tienda (no se pisan al traer de Shopify). */
  async productsWithPendingPush(shopId: number, productIds: number[], tx: Executor = this.db): Promise<Set<number>> {
    if (productIds.length === 0) return new Set();
    const rows = await tx
      .select({ id: shopifyProductPushes.productId })
      .from(shopifyProductPushes)
      .where(
        and(
          eq(shopifyProductPushes.shopId, shopId),
          inArray(shopifyProductPushes.productId, productIds),
          inArray(shopifyProductPushes.status, ['pending', 'processing', 'error']),
        ),
      );
    return new Set(rows.map((r) => r.id));
  }

  /** Bodegas de la tienda en modo espejo: solo en ellas el stock de Shopify es el mismo que el del ERP. */
  async mirrorLocationIds(shopId: number, tx: Executor = this.db): Promise<Set<number>> {
    const rows = await tx
      .select({ id: shopLocations.locationId })
      .from(shopLocations)
      .where(and(eq(shopLocations.shopId, shopId), eq(shopLocations.stockSyncMode, 'MIRROR')));
    return new Set(rows.map((r) => r.id));
  }

  /** Ítems con un envío de stock a la tienda aún sin entregar (Shopify todavía no tiene el valor del ERP). */
  async itemsWithPendingStockPush(shopId: number, itemIds: number[], tx: Executor = this.db): Promise<Set<number>> {
    if (itemIds.length === 0) return new Set();
    const rows = await tx
      .select({ id: shopifyStockPushes.inventoryItemId })
      .from(shopifyStockPushes)
      .where(
        and(
          eq(shopifyStockPushes.shopId, shopId),
          inArray(shopifyStockPushes.inventoryItemId, itemIds),
          inArray(shopifyStockPushes.status, ['pending', 'processing', 'error']),
        ),
      );
    return new Set(rows.map((r) => r.id));
  }

  /**
   * Iguala las colecciones del producto a las que tiene en la tienda. Solo las vinculadas a ella y sin cambios
   * del ERP por enviar; en las que ya estaba conserva su lugar.
   */
  async setProductShopCollections(tenantId: number, shopId: number, productId: number, collectionIds: number[], tx: Tx): Promise<void> {
    const pending = await this.collectionsWithPendingPush(shopId, tx);
    const keep = [...new Set([...collectionIds, ...pending])];
    await tx
      .delete(productCollections)
      .where(
        and(
          eq(productCollections.tenantId, tenantId),
          eq(productCollections.productId, productId),
          inArray(productCollections.collectionId, this.linkedIds(shopId, 'COLLECTION', tx)),
          keep.length > 0 ? notInArray(productCollections.collectionId, keep) : undefined,
        ),
      );
    const toAdd = collectionIds.filter((id) => !pending.has(id));
    if (toAdd.length === 0) return;
    const rows = await tx.select({ id: collections.id, type: collections.type }).from(collections).where(inArray(collections.id, toAdd));
    await tx
      .insert(productCollections)
      .values(rows.map((c) => ({ tenantId, productId, collectionId: c.id, selected: c.type === 'MANUAL' })))
      .onConflictDoNothing();
  }

  // ---------- sincronización periódica ----------

  async tenantSlug(tenantId: number): Promise<string> {
    const [row] = await this.db.select({ slug: tenants.slug }).from(tenants).where(eq(tenants.id, tenantId)).limit(1);
    return row?.slug ?? '';
  }

  /** Desde cuándo buscar cambios: tras una importación completa, desde que empezó. */
  async setCursor(tenantId: number, shopId: number, cursorAt: Date): Promise<void> {
    await this.db
      .insert(shopifySyncStates)
      .values({ tenantId, shopId, cursorAt })
      .onConflictDoUpdate({ target: shopifySyncStates.shopId, set: { cursorAt, updatedAt: new Date() } });
  }

  /**
   * Toma las tiendas conectadas que toca revisar (no revisadas en `everyMs`) y las bloquea 10 minutos
   * (SKIP LOCKED: con varias instancias de la API, cada tienda la revisa una sola).
   */
  async claimDuePolls(everyMs: number): Promise<{ tenantId: number; shopId: number; cursorAt: Date | null }[]> {
    await this.db.execute(sql`
      insert into ${shopifySyncStates} (tenant_id, shop_id)
      select tenant_id, id from shops where status = 'installed'
      on conflict (shop_id) do nothing`);
    const result = await this.db.execute<Record<string, unknown>>(sql`
      update ${shopifySyncStates} set locked_until = now() + interval '10 minutes', updated_at = now()
      where id in (
        select ss.id from ${shopifySyncStates} ss
        join shops s on s.id = ss.shop_id and s.status = 'installed'
        where (ss.locked_until is null or ss.locked_until < now())
          and (ss.last_run_at is null or ss.last_run_at <= now() - make_interval(secs => ${Math.floor(everyMs / 1000)}))
        order by ss.last_run_at nulls first
        for update of ss skip locked
      )
      returning tenant_id, shop_id, cursor_at`);
    return result.rows.map((r) => ({
      tenantId: Number(r.tenant_id),
      shopId: Number(r.shop_id),
      cursorAt: r.cursor_at ? new Date(r.cursor_at as string) : null,
    }));
  }

  /** Toma una tienda conectada para revisarla ya (undefined si otra instancia la está revisando). */
  async claimShopPoll(shopId: number): Promise<{ tenantId: number; shopId: number; cursorAt: Date | null } | undefined> {
    await this.db.execute(sql`
      insert into ${shopifySyncStates} (tenant_id, shop_id)
      select tenant_id, id from shops where id = ${shopId} and status = 'installed'
      on conflict (shop_id) do nothing`);
    const result = await this.db.execute<Record<string, unknown>>(sql`
      update ${shopifySyncStates} ss set locked_until = now() + interval '10 minutes', updated_at = now()
      from shops s
      where ss.shop_id = ${shopId} and s.id = ss.shop_id and s.status = 'installed'
        and (ss.locked_until is null or ss.locked_until < now())
      returning ss.tenant_id, ss.shop_id, ss.cursor_at`);
    const r = result.rows[0];
    return r ? { tenantId: Number(r.tenant_id), shopId: Number(r.shop_id), cursorAt: r.cursor_at ? new Date(r.cursor_at as string) : null } : undefined;
  }

  /** Tienda importada antes de existir la sincronización: se busca desde el último dato traído. */
  async lastSyncedAt(shopId: number): Promise<Date | null> {
    const [row] = await this.db
      .select({ at: sql<string | null>`max(${shopifyResourceLinks.syncedAt})` })
      .from(shopifyResourceLinks)
      .where(eq(shopifyResourceLinks.shopId, shopId));
    return row?.at ? new Date(row.at) : null;
  }

  /** Fin de la revisión: libera la tienda; si salió bien, avanza el cursor. */
  async finishPoll(shopId: number, outcome: { cursorAt: Date; result: ShopifyPollResult } | { error: string }): Promise<void> {
    const ok = 'result' in outcome;
    await this.db
      .update(shopifySyncStates)
      .set({
        lockedUntil: null,
        lastRunAt: new Date(),
        ...(ok ? { cursorAt: outcome.cursorAt, lastResult: outcome.result, lastError: null } : { lastError: outcome.error.slice(0, 1000) }),
      })
      .where(eq(shopifySyncStates.shopId, shopId));
  }
}
