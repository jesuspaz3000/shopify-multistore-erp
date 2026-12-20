import type { SyncIssue, SyncQueueKind, SyncQueueSummary } from '@erp/contracts';
import { type SQL, sql } from 'drizzle-orm';
import type { Permission } from '../identity/index.js';

/** Cola de envíos de cada tipo y los permisos para verla y para reintentar o descartar. */
export const SYNC_QUEUES: Record<SyncQueueKind, { table: string; read: Permission; write: Permission }> = {
  product: { table: 'shopify_product_pushes', read: 'catalog:read', write: 'catalog:write' },
  stock: { table: 'shopify_stock_pushes', read: 'inventory:read', write: 'inventory:write' },
  collection: { table: 'shopify_collection_pushes', read: 'catalog:read', write: 'catalog:write' },
  customer: { table: 'shopify_customer_pushes', read: 'customers:read', write: 'customers:write' },
  company: { table: 'shopify_company_pushes', read: 'customers:read', write: 'customers:write' },
  segment: { table: 'shopify_segment_pushes', read: 'customers:read', write: 'customers:write' },
};

export function queueTable(kind: SyncQueueKind): SQL {
  return sql.raw(SYNC_QUEUES[kind].table);
}

/** Falló y se reintenta solo (aún en cola) o ya agotó los reintentos. */
export const ISSUE_CONDITION = sql.raw(`(q.status = 'error' or (q.status = 'pending' and q.attempts > 0 and q.last_error is not null))`);

/**
 * Qué se envía (nombre y detalle) de cada tipo de cola: `entity_id`, `label`, `detail`, `deleted`.
 * Para el stock, el producto de la variante, con la variante, el SKU, la bodega y la diferencia.
 */
export function entityJoin(kind: SyncQueueKind): { select: SQL; join: SQL } {
  switch (kind) {
    case 'product':
      return simple('products', 'product_id', 'e.title', `'Producto #' || q.product_id`);
    case 'collection':
      return simple('collections', 'collection_id', 'e.title', `'Colección #' || q.collection_id`);
    case 'company':
      return simple('companies', 'company_id', 'e.name', `'Empresa #' || q.company_id`);
    case 'segment':
      return simple('customer_segments', 'segment_id', 'e.name', `'Segmento #' || q.segment_id`);
    case 'customer':
      return {
        select: sql.raw(`q.customer_id as entity_id,
          coalesce(nullif(trim(concat_ws(' ', e.first_name, e.last_name)), ''), e.email, e.phone, 'Cliente #' || q.customer_id) as label,
          case when nullif(trim(concat_ws(' ', e.first_name, e.last_name)), '') is not null then e.email end as detail,
          (e.id is null or e.deleted_at is not null) as deleted`),
        join: sql.raw(`left join customers e on e.id = q.customer_id`),
      };
    case 'stock':
      return {
        select: sql.raw(`v.product_id as entity_id,
          coalesce(p.title, 'Variante eliminada') as label,
          concat_ws(' · ', nullif(v.title, 'Default Title'), v.sku, l.name, case when q.delta > 0 then '+' else '' end || q.delta) as detail,
          (p.id is null or p.deleted_at is not null or v.deleted_at is not null) as deleted`),
        join: sql.raw(`left join lateral (
            select pv.product_id, pv.title, pv.sku, pv.deleted_at from product_variants pv
            where pv.inventory_item_id = q.inventory_item_id order by pv.deleted_at nulls first limit 1
          ) v on true
          left join products p on p.id = v.product_id
          left join locations l on l.id = q.location_id`),
      };
  }
}

function simple(table: string, column: string, label: string, fallback: string): { select: SQL; join: SQL } {
  return {
    select: sql.raw(`q.${column} as entity_id, coalesce(${label}, ${fallback}) as label, null::text as detail, (e.id is null or e.deleted_at is not null) as deleted`),
    join: sql.raw(`left join ${table} e on e.id = q.${column}`),
  };
}

const iso = (value: unknown): string | null => (value == null ? null : new Date(value as string).toISOString());

export function toQueueSummary(kind: SyncQueueKind, row: Record<string, unknown> | undefined): SyncQueueSummary {
  return {
    kind,
    pending: Number(row?.pending ?? 0),
    retrying: Number(row?.retrying ?? 0),
    failed: Number(row?.failed ?? 0),
    sentLast24h: Number(row?.sent ?? 0),
    lastSentAt: iso(row?.last_sent_at),
  };
}

export type IssueRow = Record<string, unknown> & { label: string; detail: string | null; last_error: string | null };

export function toIssue(row: IssueRow, shops: Map<number, SyncIssue['shop']>): SyncIssue {
  const shopId = Number(row.shop_id);
  const failed = row.status === 'error';
  return {
    kind: row.kind as SyncQueueKind,
    id: Number(row.id),
    shop: shops.get(shopId) ?? { id: shopId, handle: '', name: `Tienda #${shopId}` },
    entity: {
      id: row.entity_id == null ? null : Number(row.entity_id),
      label: row.label,
      detail: row.detail || null,
      deleted: row.deleted === true,
    },
    status: failed ? 'failed' : 'retrying',
    message: row.last_error || 'Error desconocido',
    attempts: Number(row.attempts),
    nextAttemptAt: failed ? null : iso(row.next_attempt_at),
    updatedAt: iso(row.updated_at)!,
  };
}
