import { Inject, Injectable } from '@nestjs/common';
import type { StockSyncMode } from '@erp/contracts';
import { and, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import { DB, type Database, type Tx } from '../../../shared/database/database.module.js';
import { productVariants } from '../../catalog/infrastructure/persistence/catalog.schema.js';
import { shopLocations } from '../../inventory/infrastructure/persistence/inventory.schema.js';
import { shopifyProductPushes, shopifyResourceLinks } from '../../sync/infrastructure/persistence/sync.schema.js';
import type { PushLocation } from './shopify-product-set.mapper.js';

export type ProductPushRow = typeof shopifyProductPushes.$inferSelect;

/** Un envío "procesando" más de esto se da por abandonado (la API se cayó a la mitad) y se reintenta. */
const STALE_LOCK = sql`interval '5 minutes'`;

@Injectable()
export class ShopifyProductPushRepository {
  constructor(@Inject(DB) private readonly db: Database) {}

  transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.db.transaction(fn);
  }

  /** Toma hasta `limit` envíos que tocan ahora (FOR UPDATE SKIP LOCKED) y anota qué revisión se envía. */
  async claimDue(limit: number): Promise<ProductPushRow[]> {
    const result = await this.db.execute<Record<string, unknown>>(sql`
      update ${shopifyProductPushes}
      set status = 'processing', locked_at = now(), attempts = attempts + 1, claimed_revision = revision, updated_at = now()
      where id in (
        select id from ${shopifyProductPushes}
        where (status = 'pending' and next_attempt_at <= now())
           or (status = 'processing' and locked_at < now() - ${STALE_LOCK})
        order by id
        limit ${limit}
        for update skip locked
      )
      returning id`);
    const ids = result.rows.map((r) => Number(r.id));
    if (ids.length === 0) return [];
    return this.db.select().from(shopifyProductPushes).where(inArray(shopifyProductPushes.id, ids)).orderBy(shopifyProductPushes.id);
  }

  /** GIDs vigentes en la tienda: el producto y sus variantes (variante del ERP -> GID). */
  async links(shopId: number, productId: number): Promise<{ productGid?: string; variantGids: Map<number, string> }> {
    const [[product], variants] = await Promise.all([
      this.db
        .select({ gid: shopifyResourceLinks.shopifyGid })
        .from(shopifyResourceLinks)
        .where(and(this.linked(shopId, 'PRODUCT'), eq(shopifyResourceLinks.erpId, productId)))
        .limit(1),
      this.db
        .select({ erpId: shopifyResourceLinks.erpId, gid: shopifyResourceLinks.shopifyGid })
        .from(shopifyResourceLinks)
        .innerJoin(productVariants, eq(productVariants.id, shopifyResourceLinks.erpId))
        .where(and(this.linked(shopId, 'PRODUCT_VARIANT'), eq(productVariants.productId, productId), isNull(productVariants.deletedAt))),
    ]);
    return { productGid: product?.gid, variantGids: new Map(variants.map((v) => [v.erpId, v.gid])) };
  }

  /** Bodegas que abastecen la tienda (con ubicación de Shopify) y su regla de stock. */
  async pushLocations(shopId: number): Promise<PushLocation[]> {
    const rows = await this.db
      .select({
        locationId: shopLocations.locationId,
        gid: shopLocations.shopifyGid,
        mode: shopLocations.stockSyncMode,
        percentage: shopLocations.stockPercentage,
        buffer: shopLocations.stockBuffer,
      })
      .from(shopLocations)
      .where(and(eq(shopLocations.shopId, shopId), eq(shopLocations.isActive, true), isNotNull(shopLocations.shopifyGid)));
    return rows.map((r) => ({
      locationId: r.locationId,
      locationGid: r.gid!,
      rule: { mode: r.mode as StockSyncMode, percentage: r.percentage, buffer: r.buffer },
    }));
  }

  /**
   * Vínculos de variantes que Shopify ya no tiene (se eliminaron en el envío): se marcan desvinculados.
   * `keepGids`: las variantes e ítems de inventario que devolvió Shopify.
   */
  async unlinkMissingVariants(shopId: number, productId: number, keepGids: string[], tx: Tx): Promise<void> {
    const variantIds = tx.select({ id: productVariants.id }).from(productVariants).where(eq(productVariants.productId, productId));
    const itemIds = tx.select({ id: productVariants.inventoryItemId }).from(productVariants).where(eq(productVariants.productId, productId));
    const keep = keepGids.length > 0 ? sql`and ${shopifyResourceLinks.shopifyGid} not in (${sql.join(keepGids, sql`, `)})` : sql``;
    await tx.execute(sql`
      update ${shopifyResourceLinks} set unlinked_at = now(), updated_at = now()
      where shop_id = ${shopId} and unlinked_at is null ${keep}
        and ((resource_type = 'PRODUCT_VARIANT' and erp_id in (${variantIds}))
          or (resource_type = 'INVENTORY_ITEM' and erp_id in (${itemIds})))`);
  }

  /** Enviado (con la revisión que se tomó). */
  async markDone(row: ProductPushRow, tx: Tx): Promise<void> {
    await tx
      .update(shopifyProductPushes)
      .set({ status: 'done', pushedAt: new Date(), lockedAt: null, lastError: null })
      .where(this.sameRevision(row));
    await this.requeueIfChanged(row, tx);
  }

  /** No se puede enviar ni se podrá (ej. el producto se eliminó o ya no está en la tienda). */
  async markSkipped(row: ProductPushRow, reason: string): Promise<void> {
    await this.db.update(shopifyProductPushes).set({ status: 'skipped', lastError: reason, lockedAt: null }).where(this.sameRevision(row));
    await this.requeueIfChanged(row);
  }

  /** Falló: vuelve a la cola con espera creciente; tras `maxAttempts` queda en error. */
  async markFailed(row: ProductPushRow, message: string, maxAttempts: number): Promise<void> {
    const final = row.attempts >= maxAttempts;
    const waitSeconds = Math.min(3600, 15 * 2 ** (row.attempts - 1)); // 15 s, 30 s, 1 min, 2 min...
    await this.db
      .update(shopifyProductPushes)
      .set({
        status: final ? 'error' : 'pending',
        lastError: message.slice(0, 1000),
        lockedAt: null,
        nextAttemptAt: sql`now() + make_interval(secs => ${waitSeconds})`,
      })
      .where(this.sameRevision(row));
    await this.requeueIfChanged(row);
  }

  /**
   * Colecciones del ERP vinculadas en la tienda (erpId -> GID). `imported` = la tienda ya tiene alguna
   * colección vinculada; si no, las colecciones nunca se importaron y no se envían (no se borran las de Shopify).
   */
  async collectionLinks(shopId: number, erpIds: number[]): Promise<{ imported: boolean; gids: Map<number, string> }> {
    const [[any], rows] = await Promise.all([
      this.db.select({ id: shopifyResourceLinks.id }).from(shopifyResourceLinks).where(this.linked(shopId, 'COLLECTION')).limit(1),
      erpIds.length === 0
        ? Promise.resolve([])
        : this.db
            .select({ erpId: shopifyResourceLinks.erpId, gid: shopifyResourceLinks.shopifyGid })
            .from(shopifyResourceLinks)
            .where(and(this.linked(shopId, 'COLLECTION'), inArray(shopifyResourceLinks.erpId, erpIds))),
    ]);
    return { imported: !!any, gids: new Map(rows.map((r) => [r.erpId, r.gid])) };
  }

  private sameRevision(row: ProductPushRow) {
    return and(eq(shopifyProductPushes.id, row.id), eq(shopifyProductPushes.revision, row.claimedRevision!));
  }

  /** El producto cambió mientras se enviaba: se envía otra vez enseguida (con su estado nuevo). */
  private async requeueIfChanged(row: ProductPushRow, tx: Database | Tx = this.db): Promise<void> {
    await tx
      .update(shopifyProductPushes)
      .set({ status: 'pending', lockedAt: null, attempts: 0, nextAttemptAt: sql`now()` })
      .where(
        and(
          eq(shopifyProductPushes.id, row.id),
          sql`${shopifyProductPushes.revision} <> ${row.claimedRevision}`,
          eq(shopifyProductPushes.status, 'processing'),
        ),
      );
  }

  private linked(shopId: number, type: 'PRODUCT' | 'PRODUCT_VARIANT' | 'COLLECTION') {
    return and(eq(shopifyResourceLinks.shopId, shopId), eq(shopifyResourceLinks.resourceType, type), isNull(shopifyResourceLinks.unlinkedAt));
  }
}
