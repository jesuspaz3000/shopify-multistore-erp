import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { DB, type Database, type Tx } from '../../../shared/database/database.module.js';
import { shopifySegmentPushes } from '../../sync/infrastructure/persistence/sync.schema.js';

export type SegmentPushRow = typeof shopifySegmentPushes.$inferSelect;

/** Un envío "procesando" más de esto se da por abandonado (la API se cayó a la mitad) y se reintenta. */
const STALE_LOCK = sql`interval '5 minutes'`;

/** Cola shopify_segment_pushes (mismo funcionamiento que la de clientes). */
@Injectable()
export class ShopifySegmentPushRepository {
  constructor(@Inject(DB) private readonly db: Database) {}

  transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.db.transaction(fn);
  }

  async claimDue(limit: number): Promise<SegmentPushRow[]> {
    const result = await this.db.execute<Record<string, unknown>>(sql`
      update ${shopifySegmentPushes}
      set status = 'processing', locked_at = now(), attempts = attempts + 1, claimed_revision = revision, updated_at = now()
      where id in (
        select id from ${shopifySegmentPushes}
        where (status = 'pending' and next_attempt_at <= now())
           or (status = 'processing' and locked_at < now() - ${STALE_LOCK})
        order by id
        limit ${limit}
        for update skip locked
      )
      returning id`);
    const ids = result.rows.map((r) => Number(r.id));
    if (ids.length === 0) return [];
    return this.db.select().from(shopifySegmentPushes).where(inArray(shopifySegmentPushes.id, ids)).orderBy(shopifySegmentPushes.id);
  }

  async markDone(row: SegmentPushRow, tx: Database | Tx = this.db): Promise<void> {
    await tx.update(shopifySegmentPushes).set({ status: 'done', pushedAt: new Date(), lockedAt: null, lastError: null }).where(this.sameRevision(row));
    await this.requeueIfChanged(row, tx);
  }

  async markSkipped(row: SegmentPushRow, reason: string): Promise<void> {
    await this.db.update(shopifySegmentPushes).set({ status: 'skipped', lastError: reason, lockedAt: null }).where(this.sameRevision(row));
    await this.requeueIfChanged(row);
  }

  async markFailed(row: SegmentPushRow, message: string, maxAttempts: number, final = false): Promise<void> {
    const waitSeconds = Math.min(3600, 15 * 2 ** (row.attempts - 1));
    await this.db
      .update(shopifySegmentPushes)
      .set({
        status: final || row.attempts >= maxAttempts ? 'error' : 'pending',
        lastError: message.slice(0, 1000),
        lockedAt: null,
        nextAttemptAt: sql`now() + make_interval(secs => ${waitSeconds})`,
      })
      .where(this.sameRevision(row));
    await this.requeueIfChanged(row);
  }

  private sameRevision(row: SegmentPushRow) {
    return and(eq(shopifySegmentPushes.id, row.id), eq(shopifySegmentPushes.revision, row.claimedRevision!));
  }

  private async requeueIfChanged(row: SegmentPushRow, tx: Database | Tx = this.db): Promise<void> {
    await tx
      .update(shopifySegmentPushes)
      .set({ status: 'pending', lockedAt: null, attempts: 0, nextAttemptAt: sql`now()` })
      .where(and(eq(shopifySegmentPushes.id, row.id), sql`${shopifySegmentPushes.revision} <> ${row.claimedRevision}`, eq(shopifySegmentPushes.status, 'processing')));
  }
}
