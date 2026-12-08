import { Inject, Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { DB, type Database } from '../../../shared/database/database.module.js';
import { shopLocations } from '../../inventory/infrastructure/persistence/inventory.schema.js';
import { shopifyResourceLinks, shopifyStockPushes } from '../../sync/infrastructure/persistence/sync.schema.js';

export type StockPushRow = typeof shopifyStockPushes.$inferSelect;

/** Un envío "procesando" más de esto se da por abandonado (la API se cayó a la mitad) y se reintenta. */
const STALE_LOCK = sql`interval '5 minutes'`;

@Injectable()
export class ShopifyStockPushRepository {
  constructor(@Inject(DB) private readonly db: Database) {}

  /**
   * Toma hasta `limit` envíos que tocan ahora y los marca "procesando". FOR UPDATE SKIP LOCKED: con
   * varias instancias de la API, cada envío lo toma una sola.
   */
  async claimDue(limit: number): Promise<StockPushRow[]> {
    const result = await this.db.execute<Record<string, unknown>>(sql`
      update ${shopifyStockPushes} set status = 'processing', locked_at = now(), attempts = attempts + 1, updated_at = now()
      where id in (
        select id from ${shopifyStockPushes}
        where (status = 'pending' and next_attempt_at <= now())
           or (status = 'processing' and locked_at < now() - ${STALE_LOCK})
        order by id
        limit ${limit}
        for update skip locked
      )
      returning id`);
    const ids = result.rows.map((r) => Number(r.id));
    if (ids.length === 0) return [];
    return this.db
      .select()
      .from(shopifyStockPushes)
      .where(sql`${shopifyStockPushes.id} in (${sql.join(ids, sql`, `)})`)
      .orderBy(shopifyStockPushes.id);
  }

  /** GIDs en la tienda: el InventoryItem de la variante y la Location de la bodega. */
  async shopifyIds(row: StockPushRow): Promise<{ itemGid?: string; locationGid?: string }> {
    const [[item], [location]] = await Promise.all([
      this.db
        .select({ gid: shopifyResourceLinks.shopifyGid })
        .from(shopifyResourceLinks)
        .where(
          and(
            eq(shopifyResourceLinks.shopId, row.shopId),
            eq(shopifyResourceLinks.resourceType, 'INVENTORY_ITEM'),
            eq(shopifyResourceLinks.erpId, row.inventoryItemId),
            sql`${shopifyResourceLinks.unlinkedAt} is null`,
          ),
        )
        .limit(1),
      this.db
        .select({ gid: shopLocations.shopifyGid })
        .from(shopLocations)
        .where(and(eq(shopLocations.shopId, row.shopId), eq(shopLocations.locationId, row.locationId)))
        .limit(1),
    ]);
    return { itemGid: item?.gid, locationGid: location?.gid ?? undefined };
  }

  async markDone(id: number, groupGid: string | null): Promise<void> {
    await this.db
      .update(shopifyStockPushes)
      .set({ status: 'done', shopifyGroupGid: groupGid, pushedAt: new Date(), lockedAt: null, lastError: null })
      .where(eq(shopifyStockPushes.id, id));
  }

  /** No se puede enviar ni se podrá (ej. la variante ya no está en esa tienda): no se reintenta. */
  async markSkipped(id: number, reason: string): Promise<void> {
    await this.db
      .update(shopifyStockPushes)
      .set({ status: 'skipped', lastError: reason, lockedAt: null })
      .where(eq(shopifyStockPushes.id, id));
  }

  /** Falló: vuelve a la cola con espera creciente; tras `maxAttempts` queda en error (reintento manual). */
  async markFailed(row: StockPushRow, message: string, maxAttempts: number): Promise<void> {
    const final = row.attempts >= maxAttempts;
    const waitSeconds = Math.min(3600, 15 * 2 ** (row.attempts - 1)); // 15 s, 30 s, 1 min, 2 min...
    await this.db
      .update(shopifyStockPushes)
      .set({
        status: final ? 'error' : 'pending',
        lastError: message.slice(0, 1000),
        lockedAt: null,
        nextAttemptAt: sql`now() + make_interval(secs => ${waitSeconds})`,
      })
      .where(eq(shopifyStockPushes.id, row.id));
  }
}
