// Contratos (esquemas y tipos) del dominio sync: importación y sincronización con Shopify.
import { z } from 'zod';

/** Aviso de la importación: un producto que no se pudo importar o un dato que se omitió. */
export type ShopifyImportWarning = { product: string | null; message: string };

/** Máximo de avisos que se devuelven (el resto se cuenta en `failed`). */
export const MAX_IMPORT_WARNINGS = 50;

/** Resultado de "Importar desde Shopify" (ubicaciones, productos y stock). */
export type ShopifyImportResponse = {
  locations: { total: number; created: number; linked: number };
  products: { total: number; created: number; updated: number; unchanged: number; failed: number };
  /** Colecciones (manuales y automáticas) con los productos de cada una. */
  collections: { total: number; created: number; updated: number };
  /** Niveles de stock (variante + bodega) que cambiaron para igualar a Shopify. */
  stock: { adjusted: number };
  /** Clientes de la tienda (null = la app aún no tiene permiso para leerlos). */
  customers: { total: number; created: number; updated: number } | null;
  warnings: ShopifyImportWarning[];
};

/** "Traer de Shopify" de un producto: stock igualado (bodegas en espejo) y avisos de datos omitidos. */
export type ShopifyProductPullResponse = { stock: { adjusted: number }; warnings: ShopifyImportWarning[] };

// ---------- Página de sincronización ----------

/** Colas de envío ERP -> Shopify. */
export const SYNC_QUEUE_KINDS = ['product', 'stock', 'collection', 'customer', 'company', 'segment'] as const;
export type SyncQueueKind = (typeof SYNC_QUEUE_KINDS)[number];
export const SYNC_QUEUE_LABELS: Record<SyncQueueKind, string> = {
  product: 'Productos',
  stock: 'Stock',
  collection: 'Colecciones',
  customer: 'Clientes',
  company: 'Empresas',
  segment: 'Segmentos',
};

/** Tienda y su última revisión de cambios en Shopify (Shopify -> ERP). */
export type SyncShopStatus = {
  id: number;
  handle: string;
  name: string;
  connected: boolean;
  /** Última revisión automática o manual (null = aún no se revisó). */
  lastSync: { at: string; result: { products: number; collections: number; stock: number; customers?: number; failed: number } | null; error: string | null } | null;
};

/** Cuántos envíos hay en cada estado (de las tiendas visibles). */
export type SyncQueueSummary = {
  kind: SyncQueueKind;
  /** En cola o enviándose. */
  pending: number;
  /** Fallaron y se reintentan solos. */
  retrying: number;
  /** Agotaron los reintentos: hay que reintentar o descartar a mano. */
  failed: number;
  /** Enviados en las últimas 24 horas. */
  sentLast24h: number;
  lastSentAt: string | null;
};

/** Un envío que falló (se reintenta solo o ya agotó los reintentos). */
export type SyncIssue = {
  kind: SyncQueueKind;
  id: number;
  shop: { id: number; handle: string; name: string };
  /** Lo que se envía: producto, colección, cliente... (para stock, el producto de la variante). */
  entity: { id: number | null; label: string; detail: string | null; deleted: boolean };
  status: 'retrying' | 'failed';
  message: string;
  attempts: number;
  /** Próximo reintento automático (solo si status = retrying). */
  nextAttemptAt: string | null;
  updatedAt: string;
};

export const MAX_SYNC_ISSUES = 100;

export type SyncOverview = {
  shops: SyncShopStatus[];
  /** Cada cuánto se revisan los cambios en Shopify (0 = revisión automática apagada). */
  pollEveryMs: number;
  /** Solo las colas que el rol puede ver. */
  queues: SyncQueueSummary[];
  /** Los más recientes primero (hasta MAX_SYNC_ISSUES). */
  issues: SyncIssue[];
  issuesTotal: number;
};

export const syncOverviewQuerySchema = z.object({ shop: z.string().trim().min(1).max(100).optional() });
export type SyncOverviewQuery = z.infer<typeof syncOverviewQuerySchema>;

/** "Reintentar todos": los envíos con error (de un tipo o de todos) de la tienda (o de todas). */
export const syncRetryAllSchema = z.object({ kind: z.enum(SYNC_QUEUE_KINDS).optional(), shop: z.string().trim().min(1).max(100).optional() });
export type SyncRetryAllData = z.infer<typeof syncRetryAllSchema>;
export type SyncActionResult = { affected: number };
