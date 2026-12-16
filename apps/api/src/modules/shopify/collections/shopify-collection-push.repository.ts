import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { DB, type Database, type Tx } from '../../../shared/database/database.module.js';
import { shops } from '../../shops/shops.schema.js';
import { shopifyCollectionPushes, shopifyResourceLinks } from '../../sync/infrastructure/persistence/sync.schema.js';

export type CollectionPushRow = typeof shopifyCollectionPushes.$inferSelect;

/** Un envío "procesando" más de esto se da por abandonado (la API se cayó a la mitad) y se reintenta. */
const STALE_LOCK = sql`interval '5 minutes'`;

/** Cola shopify_collection_pushes (mismo funcionamiento que la de productos). */
@Injectable()
export class ShopifyCollectionPushRepository {
  constructor(@Inject(DB) private readonly db: Database) {}

  transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.db.transaction(fn);
  }

  /** Toma hasta `limit` envíos que tocan ahora (FOR UPDATE SKIP LOCKED) y anota qué revisión se envía. */
  async claimDue(limit: number): Promise<CollectionPushRow[]> {
    const result = await this.db.execute<Record<string, unknown>>(sql`
      update ${shopifyCollectionPushes}
      set status = 'processing', locked_at = now(), attempts = attempts + 1, claimed_revision = revision, updated_at = now()
      where id in (
        select id from ${shopifyCollectionPushes}
        where (status = 'pending' and next_attempt_at <= now())
           or (status = 'processing' and locked_at < now() - ${STALE_LOCK})
        order by id
        limit ${limit}
        for update skip locked
      )
      returning id`);
    const ids = result.rows.map((r) => Number(r.id));
    if (ids.length === 0) return [];
    return this.db.select().from(shopifyCollectionPushes).where(inArray(shopifyCollectionPushes.id, ids)).orderBy(shopifyCollectionPushes.id);
  }

  /** Vínculo vigente de la colección en la tienda. `remoteUrl` = la imagen que tiene allí. */
  async link(shopId: number, collectionId: number): Promise<{ gid: string; shopifyUpdatedAt: Date | null; remoteUrl: string | null } | undefined> {
    const [row] = await this.db
      .select({ gid: shopifyResourceLinks.shopifyGid, shopifyUpdatedAt: shopifyResourceLinks.shopifyUpdatedAt, remoteUrl: shopifyResourceLinks.remoteUrl })
      .from(shopifyResourceLinks)
      .where(and(this.linked(shopId, 'COLLECTION'), eq(shopifyResourceLinks.erpId, collectionId)))
      .limit(1);
    return row;
  }

  /** GIDs en la tienda de esos productos (los que no están en ella no aparecen). */
  async productGids(shopId: number, productIds: number[]): Promise<Map<number, string>> {
    const result = new Map<number, string>();
    for (let i = 0; i < productIds.length; i += 1000) {
      const rows = await this.db
        .select({ erpId: shopifyResourceLinks.erpId, gid: shopifyResourceLinks.shopifyGid })
        .from(shopifyResourceLinks)
        .where(and(this.linked(shopId, 'PRODUCT'), inArray(shopifyResourceLinks.erpId, productIds.slice(i, i + 1000))));
      for (const r of rows) result.set(r.erpId, r.gid);
    }
    return result;
  }

  /** De esos GIDs, los de productos vinculados al ERP (los demás no los conoce: no se tocan). */
  async knownProductGids(shopId: number, gids: string[]): Promise<Set<string>> {
    const result = new Set<string>();
    for (let i = 0; i < gids.length; i += 1000) {
      const rows = await this.db
        .select({ gid: shopifyResourceLinks.shopifyGid })
        .from(shopifyResourceLinks)
        .where(and(this.linked(shopId, 'PRODUCT'), inArray(shopifyResourceLinks.shopifyGid, gids.slice(i, i + 1000))));
      for (const r of rows) result.add(r.gid);
    }
    return result;
  }

  async shopCurrency(shopId: number): Promise<string> {
    const [row] = await this.db.select({ currency: shops.currencyCode }).from(shops).where(eq(shops.id, shopId)).limit(1);
    return row?.currency ?? 'USD';
  }

  async unlink(shopId: number, collectionId: number, tx: Tx): Promise<void> {
    await tx
      .update(shopifyResourceLinks)
      .set({ unlinkedAt: new Date() })
      .where(and(this.linked(shopId, 'COLLECTION'), eq(shopifyResourceLinks.erpId, collectionId)));
  }

  /** Enviado. `note`: aviso que no impidió el envío (ej. no se pudo publicar en los canales). */
  async markDone(row: CollectionPushRow, imageMediaId: number | null, note: string | null, tx: Tx): Promise<void> {
    await tx
      .update(shopifyCollectionPushes)
      .set({ status: 'done', pushedAt: new Date(), lockedAt: null, lastError: note?.slice(0, 1000) ?? null, imageMediaId })
      .where(this.sameRevision(row));
    await this.requeueIfChanged(row, tx);
  }

  async markSkipped(row: CollectionPushRow, reason: string): Promise<void> {
    await this.db.update(shopifyCollectionPushes).set({ status: 'skipped', lastError: reason, lockedAt: null }).where(this.sameRevision(row));
    await this.requeueIfChanged(row);
  }

  /** Falló: vuelve a la cola con espera creciente; tras `maxAttempts` queda en error. */
  async markFailed(row: CollectionPushRow, message: string, maxAttempts: number): Promise<void> {
    const waitSeconds = Math.min(3600, 15 * 2 ** (row.attempts - 1)); // 15 s, 30 s, 1 min, 2 min...
    await this.db
      .update(shopifyCollectionPushes)
      .set({
        status: row.attempts >= maxAttempts ? 'error' : 'pending',
        lastError: message.slice(0, 1000),
        lockedAt: null,
        nextAttemptAt: sql`now() + make_interval(secs => ${waitSeconds})`,
      })
      .where(this.sameRevision(row));
    await this.requeueIfChanged(row);
  }

  private sameRevision(row: CollectionPushRow) {
    return and(eq(shopifyCollectionPushes.id, row.id), eq(shopifyCollectionPushes.revision, row.claimedRevision!));
  }

  /** La colección cambió mientras se enviaba: se envía otra vez enseguida (con su estado nuevo). */
  private async requeueIfChanged(row: CollectionPushRow, tx: Database | Tx = this.db): Promise<void> {
    await tx
      .update(shopifyCollectionPushes)
      .set({ status: 'pending', lockedAt: null, attempts: 0, nextAttemptAt: sql`now()` })
      .where(
        and(
          eq(shopifyCollectionPushes.id, row.id),
          sql`${shopifyCollectionPushes.revision} <> ${row.claimedRevision}`,
          eq(shopifyCollectionPushes.status, 'processing'),
        ),
      );
  }

  private linked(shopId: number, type: 'PRODUCT' | 'COLLECTION') {
    return and(eq(shopifyResourceLinks.shopId, shopId), eq(shopifyResourceLinks.resourceType, type), isNull(shopifyResourceLinks.unlinkedAt));
  }
}
