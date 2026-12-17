import { Inject, Injectable } from '@nestjs/common';
import { likePattern } from '@erp/contracts';
import { and, count, eq, inArray, isNotNull, isNull, ne, or, type SQL, sql } from 'drizzle-orm';
import { DB, type Database, type Tx } from '../../shared/database/database.module.js';
import { users } from '../identity/identity.schema.js';
import { shops } from '../shops/shops.schema.js';
import { shopifySegmentPushes } from '../sync/infrastructure/persistence/sync.schema.js';
import { customers } from './customers.schema.js';
import { customerSegments } from './segments.schema.js';

export type SegmentRow = typeof customerSegments.$inferSelect;
type Executor = Database | Tx;

/** Qué clientes cuenta un segmento: los de su tienda, o (solo del ERP) todos los que ve el usuario. */
export type SegmentScope = { shopId: number | null; allowedShopIds: number[] | null };

/** Un segmento leído de Shopify. */
export type SegmentSnapshot = { gid: string; name: string; query: string; createdOn: Date; editedOn: Date };

const alive = (tenantId: number) => and(eq(customerSegments.tenantId, tenantId), isNull(customerSegments.deletedAt));

@Injectable()
export class SegmentsRepository {
  constructor(@Inject(DB) private readonly db: Database) {}

  transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.db.transaction(fn);
  }

  private detailQuery() {
    return this.db
      .select({
        segment: customerSegments,
        shopName: shops.name,
        timezone: shops.ianaTimezone,
        creator: sql<string | null>`nullif(trim(concat_ws(' ', ${users.firstName}, ${users.lastName})), '')`,
      })
      .from(customerSegments)
      .leftJoin(shops, eq(shops.id, customerSegments.shopId))
      .leftJoin(users, eq(users.id, customerSegments.createdByUserId));
  }

  /** Segmentos visibles (de una tienda, o de las tiendas del usuario y los del ERP). */
  list(tenantId: number, shopId: number | undefined, allowedShopIds: number[] | null, q: string | undefined) {
    const filters: (SQL | undefined)[] = [alive(tenantId)];
    if (shopId) filters.push(eq(customerSegments.shopId, shopId));
    else if (allowedShopIds)
      filters.push(or(isNull(customerSegments.shopId), allowedShopIds.length ? inArray(customerSegments.shopId, allowedShopIds) : sql`false`));
    if (q) filters.push(sql`${customerSegments.name} ilike ${likePattern(q)}`);
    return this.detailQuery()
      .where(and(...filters))
      .limit(1000);
  }

  async find(tenantId: number, id: number) {
    const [row] = await this.detailQuery()
      .where(and(alive(tenantId), eq(customerSegments.id, id)))
      .limit(1);
    return row;
  }

  /** Para la cola de envíos: también los eliminados (hay que borrarlos en Shopify). */
  async forPush(id: number) {
    const [row] = await this.db.select().from(customerSegments).where(eq(customerSegments.id, id)).limit(1);
    return row;
  }

  async nameTaken(tenantId: number, shopId: number | null, name: string, exceptId?: number): Promise<boolean> {
    const [row] = await this.db
      .select({ id: customerSegments.id })
      .from(customerSegments)
      .where(
        and(
          alive(tenantId),
          shopId ? eq(customerSegments.shopId, shopId) : isNull(customerSegments.shopId),
          sql`lower(${customerSegments.name}) = lower(${name})`,
          exceptId ? ne(customerSegments.id, exceptId) : undefined,
        ),
      )
      .limit(1);
    return !!row;
  }

  async insert(values: typeof customerSegments.$inferInsert, tx: Tx): Promise<SegmentRow> {
    const [row] = await tx.insert(customerSegments).values(values).returning();
    return row;
  }

  /** Guarda si la versión coincide (undefined si otra persona guardó antes). */
  async update(tenantId: number, id: number, version: number, values: Pick<SegmentRow, 'name' | 'query'>, tx: Tx): Promise<SegmentRow | undefined> {
    const [row] = await tx
      .update(customerSegments)
      .set({ ...values, editedOn: new Date(), version: sql`${customerSegments.version} + 1` })
      .where(and(alive(tenantId), eq(customerSegments.id, id), eq(customerSegments.version, version)))
      .returning();
    return row;
  }

  async softDelete(tenantId: number, ids: number[], tx: Tx) {
    return tx
      .update(customerSegments)
      .set({ deletedAt: new Date() })
      .where(and(alive(tenantId), inArray(customerSegments.id, ids)))
      .returning({ id: customerSegments.id, shopId: customerSegments.shopId, name: customerSegments.name, query: customerSegments.query });
  }

  // ---------- conteo ----------

  /** Clientes vivos del alcance que cumplen `where` (sin `where`: todos). */
  async countCustomers(tenantId: number, scope: SegmentScope, where?: SQL): Promise<number> {
    const filters: (SQL | undefined)[] = [eq(customers.tenantId, tenantId), isNull(customers.deletedAt), where];
    if (scope.shopId) filters.push(eq(customers.shopId, scope.shopId));
    else if (scope.allowedShopIds)
      filters.push(or(isNull(customers.shopId), scope.allowedShopIds.length ? inArray(customers.shopId, scope.allowedShopIds) : sql`false`));
    const [row] = await this.db
      .select({ n: count() })
      .from(customers)
      .where(and(...filters));
    return row?.n ?? 0;
  }

  async shopTimezone(shopId: number): Promise<string | null> {
    const [row] = await this.db.select({ tz: shops.ianaTimezone }).from(shops).where(eq(shops.id, shopId)).limit(1);
    return row?.tz ?? null;
  }

  // ---------- cola de envíos a Shopify ----------

  async enqueuePush(tenantId: number, shopId: number, segmentId: number, tx: Tx): Promise<void> {
    await tx
      .insert(shopifySegmentPushes)
      .values({ tenantId, shopId, segmentId })
      .onConflictDoUpdate({
        target: shopifySegmentPushes.segmentId,
        set: { revision: sql`${shopifySegmentPushes.revision} + 1`, status: 'pending', attempts: 0, nextAttemptAt: sql`now()`, lastError: null },
      });
  }

  async pushesOf(segmentIds: number[]) {
    if (segmentIds.length === 0) return [];
    return this.db.select().from(shopifySegmentPushes).where(inArray(shopifySegmentPushes.segmentId, segmentIds));
  }

  async requeue(segmentId: number): Promise<number> {
    const rows = await this.db
      .update(shopifySegmentPushes)
      .set({ status: 'pending', attempts: 0, nextAttemptAt: sql`now()`, lastError: null })
      .where(and(eq(shopifySegmentPushes.segmentId, segmentId), inArray(shopifySegmentPushes.status, ['error', 'skipped'])))
      .returning({ id: shopifySegmentPushes.id });
    return rows.length;
  }

  // ---------- importación desde Shopify ----------

  async byGids(shopId: number, gids: string[], tx: Executor = this.db) {
    if (gids.length === 0) return new Map<string, SegmentRow>();
    const rows = await tx
      .select()
      .from(customerSegments)
      .where(and(eq(customerSegments.shopId, shopId), inArray(customerSegments.shopifyGid, gids)));
    return new Map(rows.map((r) => [r.shopifyGid!, r]));
  }

  /** Segmentos con un cambio del ERP que aún no llegó a la tienda (la importación no los pisa). */
  async withPendingPush(shopId: number, tx: Executor = this.db): Promise<Set<number>> {
    const rows = await tx
      .select({ id: shopifySegmentPushes.segmentId })
      .from(shopifySegmentPushes)
      .where(and(eq(shopifySegmentPushes.shopId, shopId), inArray(shopifySegmentPushes.status, ['pending', 'processing', 'error'])));
    return new Set(rows.map((r) => r.id));
  }

  async saveSnapshot(tenantId: number, shopId: number, snap: SegmentSnapshot, existing: SegmentRow | undefined, tx: Tx): Promise<'created' | 'updated'> {
    const values = { name: snap.name, query: snap.query, createdOn: snap.createdOn, editedOn: snap.editedOn, shopifyUpdatedAt: snap.editedOn, deletedAt: null };
    if (existing) {
      await tx
        .update(customerSegments)
        .set({ ...values, version: sql`${customerSegments.version} + 1` })
        .where(eq(customerSegments.id, existing.id));
      return 'updated';
    }
    // Un nombre igual a uno del ERP sin vincular (mismo nombre en la tienda): se vincula en vez de duplicar.
    const [same] = await tx
      .select({ id: customerSegments.id })
      .from(customerSegments)
      .where(and(alive(tenantId), eq(customerSegments.shopId, shopId), isNull(customerSegments.shopifyGid), sql`lower(${customerSegments.name}) = lower(${snap.name})`))
      .limit(1);
    if (same) {
      await tx
        .update(customerSegments)
        .set({ ...values, shopifyGid: snap.gid, version: sql`${customerSegments.version} + 1` })
        .where(eq(customerSegments.id, same.id));
      return 'updated';
    }
    await tx.insert(customerSegments).values({ tenantId, shopId, shopifyGid: snap.gid, origin: 'SHOPIFY', ...values });
    return 'created';
  }

  /** Importación completa: los vinculados que ya no están en Shopify se eliminaron allí (salvo cambios pendientes). */
  async removeMissing(shopId: number, seen: Set<string>, pending: Set<number>, tx: Tx): Promise<number> {
    const linked = await tx
      .select({ id: customerSegments.id, gid: customerSegments.shopifyGid })
      .from(customerSegments)
      .where(and(eq(customerSegments.shopId, shopId), isNotNull(customerSegments.shopifyGid), isNull(customerSegments.deletedAt)));
    const gone = linked.filter((s) => !seen.has(s.gid!) && !pending.has(s.id)).map((s) => s.id);
    if (gone.length) await tx.update(customerSegments).set({ deletedAt: new Date() }).where(inArray(customerSegments.id, gone));
    return gone.length;
  }

  async linkToShopify(id: number, gid: string, editedOn: Date, tx: Executor = this.db): Promise<void> {
    await tx.update(customerSegments).set({ shopifyGid: gid, shopifyUpdatedAt: editedOn }).where(eq(customerSegments.id, id));
  }
}
