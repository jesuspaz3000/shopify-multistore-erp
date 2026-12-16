import { Inject, Injectable } from '@nestjs/common';
import {
  type CollectionCondition,
  type CollectionMatchType,
  type CollectionOption,
  type CollectionSortOrder,
  type CollectionsQuery,
  likePattern,
} from '@erp/contracts';
import { and, asc, count, eq, ilike, inArray, isNull, like, notInArray, or, type SQL, sql } from 'drizzle-orm';
import { DB, type Database, type Tx } from '../../../shared/database/database.module.js';
import { shops } from '../../shops/shops.schema.js';
import { shopifyCollectionPushes, shopifyResourceLinks } from '../../sync/infrastructure/persistence/sync.schema.js';
import { collectionRules, collections, productCollections, products } from '../infrastructure/persistence/catalog.schema.js';
import { conditionsSql, idArray, sortSql } from './collection-membership.js';

type Executor = Database | Tx;
export type CollectionRow = typeof collections.$inferSelect;
export type CollectionMembership = { matchType: CollectionMatchType; conditions: CollectionCondition[] };
type PreviewParams = CollectionMembership & { productIds: number[]; sortOrder: CollectionSortOrder; page: number; pageSize: number };

const OPTION = { id: collections.id, title: collections.title, handle: collections.handle, type: collections.type };
const active = (tenantId: number) => and(eq(collections.tenantId, tenantId), isNull(collections.deletedAt));

@Injectable()
export class CollectionsRepository {
  constructor(@Inject(DB) private readonly db: Database) {}

  transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.db.transaction(fn);
  }

  // ---------- lectura ----------

  /** Colecciones vigentes de la empresa, por nombre. */
  options(tenantId: number): Promise<CollectionOption[]> {
    return this.db.select(OPTION).from(collections).where(active(tenantId)).orderBy(asc(collections.title), asc(collections.id));
  }

  /** Una página de la lista. `shopId`: las que están en esa tienda (o se están creando en ella). */
  async listPage(tenantId: number, query: CollectionsQuery, shopId?: number) {
    const filters = [active(tenantId)];
    if (query.q) filters.push(ilike(collections.title, likePattern(query.q)));
    if (query.type) filters.push(eq(collections.type, query.type));
    if (shopId) {
      filters.push(sql`(
        exists (select 1 from shopify_resource_links l
          where l.erp_id = "collections"."id" and l.resource_type = 'COLLECTION' and l.shop_id = ${shopId} and l.unlinked_at is null)
        or exists (select 1 from shopify_collection_pushes p where p.collection_id = "collections"."id" and p.shop_id = ${shopId}))`);
    }
    const where = and(...filters);
    const [items, [{ total }]] = await Promise.all([
      this.db
        .select()
        .from(collections)
        .where(where)
        .orderBy(asc(collections.title), asc(collections.id))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
      this.db.select({ total: count() }).from(collections).where(where),
    ]);
    return { items, total };
  }

  async findById(tenantId: number, id: number, options: { deleted?: boolean } = {}): Promise<CollectionRow | undefined> {
    const where = options.deleted ? eq(collections.tenantId, tenantId) : active(tenantId);
    const [row] = await this.db
      .select()
      .from(collections)
      .where(and(where, eq(collections.id, id)))
      .limit(1);
    return row;
  }

  /** De las indicadas, las vigentes de la empresa. */
  byIds(tenantId: number, ids: number[], tx: Executor = this.db): Promise<CollectionOption[]> {
    if (ids.length === 0) return Promise.resolve([]);
    return tx
      .select(OPTION)
      .from(collections)
      .where(and(active(tenantId), inArray(collections.id, ids)));
  }

  /** Colecciones vigentes donde está el producto. */
  ofProduct(tenantId: number, productId: number, tx: Executor = this.db): Promise<CollectionOption[]> {
    return tx
      .select(OPTION)
      .from(productCollections)
      .innerJoin(collections, eq(collections.id, productCollections.collectionId))
      .where(and(eq(productCollections.tenantId, tenantId), eq(productCollections.productId, productId), isNull(collections.deletedAt)))
      .orderBy(asc(collections.title));
  }

  /** Condiciones de cada colección, en orden. */
  async rulesOf(tenantId: number, collectionIds: number[], tx: Executor = this.db): Promise<Map<number, CollectionCondition[]>> {
    const result = new Map<number, CollectionCondition[]>(collectionIds.map((id) => [id, []]));
    if (collectionIds.length === 0) return result;
    const rows = await tx
      .select()
      .from(collectionRules)
      .where(and(eq(collectionRules.tenantId, tenantId), inArray(collectionRules.collectionId, collectionIds)))
      .orderBy(asc(collectionRules.position));
    for (const { collectionId, field, relation, values, valuesMatch, unit, includeDescendants } of rows) {
      result.get(collectionId)!.push({ field, relation, values, valuesMatch, unit, includeDescendants });
    }
    return result;
  }

  /** Cuántos productos vigentes tiene cada colección. */
  async productCounts(tenantId: number, collectionIds: number[]): Promise<Map<number, number>> {
    if (collectionIds.length === 0) return new Map();
    const rows = await this.db
      .select({ id: productCollections.collectionId, total: count() })
      .from(productCollections)
      .innerJoin(products, eq(products.id, productCollections.productId))
      .where(and(eq(productCollections.tenantId, tenantId), inArray(productCollections.collectionId, collectionIds), isNull(products.deletedAt)))
      .groupBy(productCollections.collectionId);
    return new Map(rows.map((r) => [r.id, r.total]));
  }

  /** Productos elegidos a mano, en orden. */
  async selectedIds(tenantId: number, collectionId: number): Promise<number[]> {
    const rows = await this.db
      .select({ id: products.id })
      .from(productCollections)
      .innerJoin(products, eq(products.id, productCollections.productId))
      .where(
        and(
          eq(productCollections.tenantId, tenantId),
          eq(productCollections.collectionId, collectionId),
          eq(productCollections.selected, true),
          isNull(products.deletedAt),
        ),
      )
      .orderBy(sql`${productCollections.position} nulls last`, asc(products.title), asc(products.id));
    return rows.map((r) => r.id);
  }

  /** Tiendas donde está (vinculada o en cola) cada colección, con el estado de su envío. */
  async shopsOf(tenantId: number, collectionIds: number[], onlyShopIds: number[] | null) {
    if (collectionIds.length === 0) return [];
    const visible = onlyShopIds ? inArray(shops.id, onlyShopIds.length > 0 ? onlyShopIds : [-1]) : undefined;
    return this.db
      .select({
        collectionId: collections.id,
        shopId: shops.id,
        shopName: shops.name,
        status: shopifyCollectionPushes.status,
        lastError: shopifyCollectionPushes.lastError,
        pushedAt: shopifyCollectionPushes.pushedAt,
      })
      .from(collections)
      .innerJoin(shops, eq(shops.tenantId, collections.tenantId))
      .leftJoin(
        shopifyResourceLinks,
        and(
          eq(shopifyResourceLinks.shopId, shops.id),
          eq(shopifyResourceLinks.resourceType, 'COLLECTION'),
          eq(shopifyResourceLinks.erpId, collections.id),
          isNull(shopifyResourceLinks.unlinkedAt),
        ),
      )
      .leftJoin(
        shopifyCollectionPushes,
        and(eq(shopifyCollectionPushes.shopId, shops.id), eq(shopifyCollectionPushes.collectionId, collections.id)),
      )
      .where(
        and(
          eq(collections.tenantId, tenantId),
          inArray(collections.id, collectionIds),
          or(sql`${shopifyResourceLinks.id} is not null`, sql`${shopifyCollectionPushes.id} is not null`),
          visible,
        ),
      )
      .orderBy(asc(shops.name));
  }

  // ---------- productos de la colección ----------

  private cards(selected: SQL<boolean>) {
    const price = (fn: 'min' | 'max') =>
      sql<string | null>`(select ${sql.raw(fn)}(pv.base_price) from product_variants pv where pv.product_id = "products"."id" and pv.deleted_at is null)`;
    return this.db
      .select({
        id: products.id,
        title: products.title,
        status: products.status,
        selected,
        featuredMediaId: sql<number | null>`(
          select pm.media_id from product_media pm where pm.product_id = "products"."id" order by pm.position limit 1)::bigint`.mapWith(Number),
        minPrice: price('min'),
        maxPrice: price('max'),
      })
      .from(products);
  }

  /** Qué productos entrarían con esas condiciones y esos elegidos (sin guardar). */
  async preview(tenantId: number, { matchType, conditions, productIds, sortOrder, page, pageSize }: PreviewParams) {
    const ids = idArray(productIds);
    const selected = sql<boolean>`("products"."id" = any(${ids}))`;
    const where = and(eq(products.tenantId, tenantId), isNull(products.deletedAt), sql`(${selected} or ${conditionsSql(conditions, matchType)})`);
    const [items, [{ total }]] = await Promise.all([
      this.cards(selected)
        .where(where)
        .orderBy(...sortSql(sortOrder, sql`array_position(${ids}, "products"."id")`))
        .limit(pageSize)
        .offset((page - 1) * pageSize),
      this.db.select({ total: count() }).from(products).where(where),
    ]);
    return { items, total };
  }

  /** Productos guardados de la colección. */
  async productsPage(tenantId: number, collection: CollectionRow, page: number, pageSize: number) {
    const join = and(eq(productCollections.productId, products.id), eq(productCollections.collectionId, collection.id));
    const where = and(eq(products.tenantId, tenantId), isNull(products.deletedAt));
    const [items, [{ total }]] = await Promise.all([
      this.cards(sql<boolean>`${productCollections.selected}`)
        .innerJoin(productCollections, join)
        .where(where)
        .orderBy(...sortSql(collection.sortOrder, sql`${productCollections.position}`))
        .limit(pageSize)
        .offset((page - 1) * pageSize),
      this.db.select({ total: count() }).from(products).innerJoin(productCollections, join).where(where),
    ]);
    return { items, total };
  }

  // ---------- escritura ----------

  async takenHandles(tenantId: number, base: string, tx: Executor): Promise<Set<string>> {
    const rows = await tx
      .select({ handle: collections.handle })
      .from(collections)
      .where(and(active(tenantId), or(eq(collections.handle, base), like(collections.handle, `${base}-%`))));
    return new Set(rows.map((r) => r.handle));
  }

  async insert(values: typeof collections.$inferInsert, tx: Tx): Promise<CollectionRow> {
    const [row] = await tx.insert(collections).values(values).returning();
    return row;
  }

  /** Actualiza solo si nadie la cambió desde `version` (concurrencia optimista). */
  async update(
    tenantId: number,
    id: number,
    version: number | undefined,
    values: Partial<typeof collections.$inferInsert>,
    tx: Tx,
  ): Promise<CollectionRow | undefined> {
    const [row] = await tx
      .update(collections)
      .set({ ...values, version: sql`${collections.version} + 1` })
      .where(and(active(tenantId), eq(collections.id, id), version === undefined ? undefined : eq(collections.version, version)))
      .returning();
    return row;
  }

  softDelete(tenantId: number, ids: number[], tx: Tx) {
    return tx
      .update(collections)
      .set({ deletedAt: new Date() })
      .where(and(active(tenantId), inArray(collections.id, ids)))
      .returning({ id: collections.id, title: collections.title, handle: collections.handle });
  }

  async replaceRules(tenantId: number, collectionId: number, conditions: CollectionCondition[], tx: Tx): Promise<void> {
    await tx.delete(collectionRules).where(and(eq(collectionRules.tenantId, tenantId), eq(collectionRules.collectionId, collectionId)));
    if (conditions.length === 0) return;
    await tx.insert(collectionRules).values(conditions.map((c, i) => ({ tenantId, collectionId, position: i + 1, ...c })));
  }

  /** De los ids indicados, cuántos son productos vigentes de la empresa. */
  async activeProducts(tenantId: number, ids: number[], tx: Tx): Promise<number> {
    if (ids.length === 0) return 0;
    const [row] = await tx
      .select({ total: count() })
      .from(products)
      .where(and(eq(products.tenantId, tenantId), isNull(products.deletedAt), sql`${products.id} = any(${idArray(ids)})`));
    return row.total;
  }

  /** Guarda los productos: los elegidos a mano (en orden) y los que cumplen las condiciones. */
  async replaceProducts(tenantId: number, collectionId: number, productIds: number[], membership: CollectionMembership, tx: Tx): Promise<void> {
    await tx.delete(productCollections).where(and(eq(productCollections.tenantId, tenantId), eq(productCollections.collectionId, collectionId)));
    for (let i = 0; i < productIds.length; i += 1000) {
      await tx
        .insert(productCollections)
        .values(productIds.slice(i, i + 1000).map((productId, j) => ({ tenantId, productId, collectionId, selected: true, position: i + j + 1 })));
    }
    if (membership.conditions.length === 0) return;
    await tx.execute(sql`
      insert into product_collections (tenant_id, product_id, collection_id, selected)
      select "products"."tenant_id", "products"."id", ${collectionId}::bigint, false from "products"
      where "products"."tenant_id" = ${tenantId} and "products"."deleted_at" is null and ${conditionsSql(membership.conditions, membership.matchType)}
      on conflict do nothing`);
  }

  /** Reemplaza las colecciones MANUALES del producto (las automáticas no se tocan; en las que sigue conserva su lugar). */
  async setManual(tenantId: number, productId: number, collectionIds: number[], tx: Tx): Promise<void> {
    const manual = tx
      .select({ id: collections.id })
      .from(collections)
      .where(and(eq(collections.tenantId, tenantId), eq(collections.type, 'MANUAL')));
    await tx
      .delete(productCollections)
      .where(
        and(
          eq(productCollections.tenantId, tenantId),
          eq(productCollections.productId, productId),
          inArray(productCollections.collectionId, manual),
          collectionIds.length > 0 ? notInArray(productCollections.collectionId, collectionIds) : undefined,
        ),
      );
    if (collectionIds.length > 0) {
      await tx
        .insert(productCollections)
        .values(collectionIds.map((collectionId) => ({ tenantId, productId, collectionId })))
        .onConflictDoNothing();
    }
  }

  /** Colecciones automáticas que evalúa el ERP (`field`: solo las que usan esa condición). */
  async evaluable(tenantId: number, field: CollectionCondition['field'] | undefined, tx: Tx): Promise<(CollectionMembership & { id: number })[]> {
    const using = field
      ? sql`exists (select 1 from collection_rules r where r.collection_id = "collections"."id" and r.field = ${field})`
      : undefined;
    const rows = await tx
      .select({ id: collections.id, matchType: collections.matchType })
      .from(collections)
      .where(and(active(tenantId), eq(collections.type, 'SMART'), eq(collections.shopifyManaged, false), using));
    const rules = await this.rulesOf(
      tenantId,
      rows.map((r) => r.id),
      tx,
    );
    return rows.map((r) => ({ ...r, conditions: rules.get(r.id)! })).filter((r) => r.conditions.length > 0);
  }

  /** Vuelve a evaluar esos productos en una colección automática (los elegidos a mano no se tocan). */
  async reevaluate(tenantId: number, { id, matchType, conditions }: CollectionMembership & { id: number }, productIds: number[], tx: Tx): Promise<void> {
    const ids = idArray(productIds);
    const matches = conditionsSql(conditions, matchType);
    await tx.execute(sql`
      delete from product_collections pc using "products"
      where pc.collection_id = ${id} and not pc.selected and "products"."id" = pc.product_id and "products"."id" = any(${ids}) and not ${matches}`);
    await tx.execute(sql`
      insert into product_collections (tenant_id, product_id, collection_id, selected)
      select "products"."tenant_id", "products"."id", ${id}::bigint, false from "products"
      where "products"."tenant_id" = ${tenantId} and "products"."deleted_at" is null and "products"."id" = any(${ids}) and ${matches}
      on conflict do nothing`);
  }

  /** Productos a los que pertenecen esos ítems de inventario. */
  async productIdsOfItems(tenantId: number, inventoryItemIds: number[], tx: Tx): Promise<number[]> {
    const result = await tx.execute<{ id: string }>(sql`
      select distinct product_id as id from product_variants
      where tenant_id = ${tenantId} and deleted_at is null and inventory_item_id = any(${idArray(inventoryItemIds)})`);
    return result.rows.map((r) => Number(r.id));
  }

  // ---------- envío a Shopify ----------

  /** De las tiendas indicadas, las conectadas de la empresa. */
  async connectedShopIds(tenantId: number, ids?: number[]): Promise<number[]> {
    if (ids?.length === 0) return [];
    const rows = await this.db
      .select({ id: shops.id })
      .from(shops)
      .where(and(eq(shops.tenantId, tenantId), eq(shops.status, 'installed'), ids ? inArray(shops.id, ids) : undefined));
    return rows.map((r) => r.id);
  }

  /**
   * Pone en cola el envío de las colecciones a las tiendas CONECTADAS donde ya están (o estaban en cola) y a
   * las de `newShopIds`. Va en la misma transacción que el cambio, como los productos.
   */
  async enqueueShopifyPush(tenantId: number, collectionIds: number[], newShopIds: number[], tx: Tx): Promise<number> {
    if (collectionIds.length === 0) return 0;
    const result = await tx.execute(sql`
      insert into ${shopifyCollectionPushes} (tenant_id, shop_id, collection_id)
      select c.tenant_id, s.id, c.id
      from collections c
      join shops s on s.tenant_id = c.tenant_id and s.status = 'installed'
      where c.tenant_id = ${tenantId} and c.id = any(${idArray(collectionIds)})
        and (s.id = any(${idArray(newShopIds)})
          or exists (select 1 from shopify_resource_links l
            where l.shop_id = s.id and l.resource_type = 'COLLECTION' and l.erp_id = c.id and l.unlinked_at is null)
          or exists (select 1 from shopify_collection_pushes p where p.shop_id = s.id and p.collection_id = c.id))
      on conflict (shop_id, collection_id) do update set
        status = 'pending', revision = ${shopifyCollectionPushes}.revision + 1, attempts = 0,
        next_attempt_at = now(), last_error = null, updated_at = now()`);
    return result.rowCount ?? 0;
  }
}
