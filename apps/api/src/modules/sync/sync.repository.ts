import { Inject, Injectable } from '@nestjs/common';
import type { SyncQueueKind, SyncShopStatus } from '@erp/contracts';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { DB, type Database } from '../../shared/database/database.module.js';
import { shops } from '../shops/shops.schema.js';
import { shopifySyncStates } from './infrastructure/persistence/sync.schema.js';
import { entityJoin, ISSUE_CONDITION, type IssueRow, queueTable } from './sync.queries.js';

export type SyncShopRow = { id: number; handle: string; name: string; status: string };

/** Envíos que se pueden tocar a mano: con error, o fallidos que esperan su reintento (nunca uno en curso). */
const ACTIONABLE = sql.raw(`(status = 'error' or (status = 'pending' and attempts > 0 and last_error is not null))`);

@Injectable()
export class SyncRepository {
  constructor(@Inject(DB) private readonly db: Database) {}

  shops(tenantId: number, handle?: string): Promise<SyncShopRow[]> {
    return this.db
      .select({ id: shops.id, handle: shops.handle, name: shops.name, status: shops.status })
      .from(shops)
      .where(and(eq(shops.tenantId, tenantId), handle ? eq(shops.handle, handle) : undefined))
      .orderBy(asc(shops.id));
  }

  async lastSyncs(shopIds: number[]): Promise<Map<number, SyncShopStatus['lastSync']>> {
    if (shopIds.length === 0) return new Map();
    const rows = await this.db
      .select({ shopId: shopifySyncStates.shopId, at: shopifySyncStates.lastRunAt, result: shopifySyncStates.lastResult, error: shopifySyncStates.lastError })
      .from(shopifySyncStates)
      .where(inArray(shopifySyncStates.shopId, shopIds));
    return new Map(rows.flatMap((r) => (r.at ? [[r.shopId, { at: r.at.toISOString(), result: r.error ? null : (r.result ?? null), error: r.error }] as const] : [])));
  }

  /** Conteos por estado de cada cola (de esas tiendas). */
  async summaries(tenantId: number, shopIds: number[], kinds: SyncQueueKind[]): Promise<Map<SyncQueueKind, Record<string, unknown>>> {
    if (shopIds.length === 0 || kinds.length === 0) return new Map();
    const parts = kinds.map(
      (kind) => sql`select ${kind} as kind,
          count(*) filter (where q.status in ('pending', 'processing') and not ${ISSUE_CONDITION}) as pending,
          count(*) filter (where q.status = 'pending' and ${ISSUE_CONDITION}) as retrying,
          count(*) filter (where q.status = 'error') as failed,
          count(*) filter (where q.status = 'done' and q.pushed_at > now() - interval '24 hours') as sent,
          max(q.pushed_at) as last_sent_at
        from ${queueTable(kind)} q
        where q.tenant_id = ${tenantId} and q.shop_id in (${sql.join(shopIds, sql`, `)})`,
    );
    const result = await this.db.execute<Record<string, unknown>>(sql.join(parts, sql` union all `));
    return new Map(result.rows.map((r) => [r.kind as SyncQueueKind, r]));
  }

  /** Envíos con problemas (los más recientes primero) y cuántos hay en total. */
  async issues(tenantId: number, shopIds: number[], kinds: SyncQueueKind[], limit: number): Promise<{ rows: IssueRow[]; total: number }> {
    if (shopIds.length === 0 || kinds.length === 0) return { rows: [], total: 0 };
    const parts = kinds.map((kind) => {
      const { select, join } = entityJoin(kind);
      return sql`select ${kind} as kind, q.id, q.shop_id, q.status, q.attempts, q.last_error, q.next_attempt_at, q.updated_at, ${select}
        from ${queueTable(kind)} q ${join}
        where q.tenant_id = ${tenantId} and q.shop_id in (${sql.join(shopIds, sql`, `)}) and ${ISSUE_CONDITION}`;
    });
    const all = sql.join(parts, sql` union all `);
    const [rows, count] = await Promise.all([
      this.db.execute<IssueRow>(sql`select * from (${all}) i order by i.updated_at desc, i.id desc limit ${limit}`),
      this.db.execute<{ total: string }>(sql`select count(*) as total from (${all}) i`),
    ]);
    return { rows: rows.rows, total: Number(count.rows[0]?.total ?? 0) };
  }

  /** Vuelve a poner en cola (ya, desde el primer intento). `ids` undefined = todos los que tienen error. Devuelve los ids. */
  async retry(kind: SyncQueueKind, tenantId: number, shopIds: number[], ids?: number[]): Promise<number[]> {
    const which = ids ? sql`id in (${sql.join(ids, sql`, `)}) and ${ACTIONABLE}` : sql`status = 'error'`;
    const result = await this.db.execute<{ id: number }>(sql`
      update ${queueTable(kind)} set status = 'pending', attempts = 0, next_attempt_at = now(), locked_at = null, last_error = null, updated_at = now()
      where tenant_id = ${tenantId} and shop_id in (${sql.join(shopIds, sql`, `)}) and ${which}
      returning id`);
    return result.rows.map((r) => Number(r.id));
  }

  /** No se envía más (queda como "no se envió" con su último error). Un cambio nuevo lo vuelve a poner en cola. */
  async discard(kind: SyncQueueKind, tenantId: number, shopIds: number[], id: number): Promise<number | null> {
    const result = await this.db.execute<{ shop_id: number }>(sql`
      update ${queueTable(kind)} set status = 'skipped', locked_at = null, updated_at = now()
      where tenant_id = ${tenantId} and shop_id in (${sql.join(shopIds, sql`, `)}) and id = ${id} and ${ACTIONABLE}
      returning shop_id`);
    return result.rows[0] ? Number(result.rows[0].shop_id) : null;
  }

  /** Tienda del envío (para auditar) o null si no existe o no es visible. */
  async shopOf(kind: SyncQueueKind, tenantId: number, id: number): Promise<number | null> {
    const result = await this.db.execute<{ shop_id: number }>(sql`select shop_id from ${queueTable(kind)} where tenant_id = ${tenantId} and id = ${id}`);
    return result.rows[0] ? Number(result.rows[0].shop_id) : null;
  }
}
