import type { SyncQueueKind, SyncShopStatus } from '@erp/contracts';

const rtf = new Intl.RelativeTimeFormat('es', { numeric: 'auto' });

/** "hace 2 minutos", "dentro de 30 segundos", "ayer"... */
export function relativeTime(iso: string, now = Date.now()): string {
  const seconds = Math.round((new Date(iso).getTime() - now) / 1000);
  if (Math.abs(seconds) < 60) return rtf.format(seconds, 'second');
  const minutes = Math.round(seconds / 60);
  if (Math.abs(minutes) < 60) return rtf.format(minutes, 'minute');
  const hours = Math.round(minutes / 60);
  return Math.abs(hours) < 24 ? rtf.format(hours, 'hour') : rtf.format(Math.round(hours / 24), 'day');
}

/** "cada 2 minutos", "cada 30 segundos". */
export function everyText(ms: number): string {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `cada ${seconds} segundos`;
  const minutes = Math.round(seconds / 60);
  return minutes === 1 ? 'cada minuto' : `cada ${minutes} minutos`;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Qué trajo la última revisión: "2 productos · 5 niveles de stock" o "Sin cambios en Shopify". */
export function pollResultText(result: NonNullable<SyncShopStatus['lastSync']>['result']): string {
  if (!result) return 'Sin datos';
  const parts = [
    result.products > 0 && plural(result.products, 'producto', 'productos'),
    result.collections > 0 && plural(result.collections, 'colección', 'colecciones'),
    result.stock > 0 && plural(result.stock, 'nivel de stock', 'niveles de stock'),
    (result.customers ?? 0) > 0 && plural(result.customers!, 'cliente', 'clientes'),
    result.failed > 0 && plural(result.failed, 'con error', 'con error'),
  ].filter(Boolean);
  return parts.length ? `Se trajo: ${parts.join(' · ')}` : 'Sin cambios en Shopify';
}

/** Ficha en el ERP de lo que se envía (el stock lleva a su producto). */
export function entityPath(shopPath: string, kind: SyncQueueKind, id: number): string {
  switch (kind) {
    case 'product':
    case 'stock':
      return `${shopPath}/products/${id}`;
    case 'collection':
      return `${shopPath}/products/collections/${id}`;
    case 'customer':
      return `${shopPath}/customers/${id}`;
    case 'company':
      return `${shopPath}/customers/companies/${id}`;
    case 'segment':
      return `${shopPath}/customers/segments/${id}`;
  }
}

/** Permiso para reintentar o descartar cada tipo de envío (igual que la API). */
export const SYNC_WRITE_PERMISSION: Record<SyncQueueKind, string> = {
  product: 'catalog:write',
  stock: 'inventory:write',
  collection: 'catalog:write',
  customer: 'customers:write',
  company: 'customers:write',
  segment: 'customers:write',
};
