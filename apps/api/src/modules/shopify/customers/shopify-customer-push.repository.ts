import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { DB, type Database, type Tx } from '../../../shared/database/database.module.js';
import { shopifyCustomerPushes } from '../../sync/infrastructure/persistence/sync.schema.js';

export type CustomerPushRow = typeof shopifyCustomerPushes.$inferSelect;

/** Un envío "procesando" más de esto se da por abandonado (la API se cayó a la mitad) y se reintenta. */
const STALE_LOCK = sql`interval '5 minutes'`;

/** Cola shopify_customer_pushes (mismo funcionamiento que la de productos y colecciones). */
@Injectable()
export class ShopifyCustomerPushRepository {
  constructor(@Inject(DB) private readonly db: Database) {}

  transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.db.transaction(fn);
  }

  /** Toma hasta `limit` envíos que tocan ahora (FOR UPDATE SKIP LOCKED) y anota qué revisión se envía. */
  async claimDue(limit: number): Promise<CustomerPushRow[]> {
    const result = await this.db.execute<Record<string, unknown>>(sql`
      update ${shopifyCustomerPushes}
      set status = 'processing', locked_at = now(), attempts = attempts + 1, claimed_revision = revision, updated_at = now()
      where id in (
        select id from ${shopifyCustomerPushes}
        where (status = 'pending' and next_attempt_at <= now())
           or (status = 'processing' and locked_at < now() - ${STALE_LOCK})
        order by id
        limit ${limit}
        for update skip locked
      )
      returning id`);
    const ids = result.rows.map((r) => Number(r.id));
    if (ids.length === 0) return [];
    return this.db.select().from(shopifyCustomerPushes).where(inArray(shopifyCustomerPushes.id, ids)).orderBy(shopifyCustomerPushes.id);
  }

  async markDone(row: CustomerPushRow, tx: Database | Tx = this.db): Promise<void> {
    await tx.update(shopifyCustomerPushes).set({ status: 'done', pushedAt: new Date(), lockedAt: null, lastError: null }).where(this.sameRevision(row));
    await this.requeueIfChanged(row, tx);
  }

  async markSkipped(row: CustomerPushRow, reason: string): Promise<void> {
    await this.db.update(shopifyCustomerPushes).set({ status: 'skipped', lastError: reason, lockedAt: null }).where(this.sameRevision(row));
    await this.requeueIfChanged(row);
  }

  /** Falló: vuelve a la cola con espera creciente; tras `maxAttempts` (o si Shopify lo rechazó) queda en error. */
  async markFailed(row: CustomerPushRow, message: string, maxAttempts: number): Promise<void> {
    const waitSeconds = Math.min(3600, 15 * 2 ** (row.attempts - 1)); // 15 s, 30 s, 1 min, 2 min...
    await this.db
      .update(shopifyCustomerPushes)
      .set({
        status: row.attempts >= maxAttempts ? 'error' : 'pending',
        lastError: message.slice(0, 1000),
        lockedAt: null,
        nextAttemptAt: sql`now() + make_interval(secs => ${waitSeconds})`,
      })
      .where(this.sameRevision(row));
    await this.requeueIfChanged(row);
  }

  private sameRevision(row: CustomerPushRow) {
    return and(eq(shopifyCustomerPushes.id, row.id), eq(shopifyCustomerPushes.revision, row.claimedRevision!));
  }

  /** El cliente cambió mientras se enviaba: se envía otra vez enseguida (con su estado nuevo). */
  private async requeueIfChanged(row: CustomerPushRow, tx: Database | Tx = this.db): Promise<void> {
    await tx
      .update(shopifyCustomerPushes)
      .set({ status: 'pending', lockedAt: null, attempts: 0, nextAttemptAt: sql`now()` })
      .where(
        and(eq(shopifyCustomerPushes.id, row.id), sql`${shopifyCustomerPushes.revision} <> ${row.claimedRevision}`, eq(shopifyCustomerPushes.status, 'processing')),
      );
  }
}
