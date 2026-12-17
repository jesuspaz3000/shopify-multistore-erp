import { index, integer, jsonb, pgTable, text, uniqueIndex, varchar } from 'drizzle-orm/pg-core';
import { fk, id, timestamps, tsz } from '../../../../shared/database/columns.js';
import { tenants } from '../../../identity/identity.schema.js';
import { shops } from '../../../shops/shops.schema.js';

// Tablas de sincronización multi-tienda.

/** Estado de un envío de stock a Shopify. */
export const STOCK_PUSH_STATUSES = ['pending', 'processing', 'done', 'error', 'skipped'] as const;
export type StockPushStatus = (typeof STOCK_PUSH_STATUSES)[number];

/**
 * Cola de envíos de stock ERP -> Shopify (patrón outbox): cada ajuste del ERP deja aquí, en su misma
 * transacción, un envío por tienda que abastece esa bodega. Se envía como DIFERENCIA (no pisa el total:
 * no se pierden ventas que Shopify haya hecho mientras tanto) y con una clave de idempotencia propia:
 * reintentar nunca lo aplica dos veces.
 */
export const shopifyStockPushes = pgTable(
  'shopify_stock_pushes',
  {
    id: id(),
    tenantId: fk()
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    shopId: fk()
      .notNull()
      .references(() => shops.id, { onDelete: 'cascade' }),
    adjustmentId: fk().notNull(), // inventory_adjustments.id (el movimiento del kardex que lo originó)
    inventoryItemId: fk().notNull(),
    locationId: fk().notNull(),
    delta: integer().notNull(), // diferencia a publicar en Shopify (ya con la regla de la bodega)
    reason: varchar({ length: 40 }).notNull(), // motivo de Shopify (correction, received, damaged...)
    status: varchar({ length: 20 }).notNull().default('pending').$type<StockPushStatus>(),
    attempts: integer().notNull().default(0),
    nextAttemptAt: tsz().notNull().defaultNow(),
    lockedAt: tsz(),
    lastError: text(),
    shopifyGroupGid: varchar({ length: 255 }), // InventoryAdjustmentGroup creado en Shopify
    pushedAt: tsz(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('shopify_stock_pushes_shop_adjustment_uq').on(t.shopId, t.adjustmentId),
    index('shopify_stock_pushes_due_idx').on(t.status, t.nextAttemptAt),
    index('shopify_stock_pushes_tenant_adjustment_idx').on(t.tenantId, t.adjustmentId),
  ],
);

/**
 * Cola de envíos de productos ERP -> Shopify: UNA fila por (tienda, producto) que hace de "pendiente".
 * Cada cambio del producto la vuelve a poner en cola y sube `revision`; el envío lleva el estado ACTUAL
 * del producto (no el del momento del cambio), así diez guardados seguidos se envían una vez.
 * Si el producto cambia mientras se envía, `revision` ya no coincide con `claimedRevision` y se envía otra vez.
 */
export const shopifyProductPushes = pgTable(
  'shopify_product_pushes',
  {
    id: id(),
    tenantId: fk()
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    shopId: fk()
      .notNull()
      .references(() => shops.id, { onDelete: 'cascade' }),
    productId: fk().notNull(),
    revision: integer().notNull().default(1),
    claimedRevision: integer(),
    status: varchar({ length: 20 }).notNull().default('pending').$type<StockPushStatus>(),
    attempts: integer().notNull().default(0),
    nextAttemptAt: tsz().notNull().defaultNow(),
    lockedAt: tsz(),
    lastError: text(),
    pushedAt: tsz(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('shopify_product_pushes_shop_product_uq').on(t.shopId, t.productId),
    index('shopify_product_pushes_due_idx').on(t.status, t.nextAttemptAt),
    index('shopify_product_pushes_tenant_product_idx').on(t.tenantId, t.productId),
  ],
);

/**
 * Cola de envíos de colecciones ERP -> Shopify: mismo funcionamiento que la de productos (una fila por tienda y
 * colección; se envía el estado ACTUAL). Una colección eliminada en el ERP también se elimina en la tienda.
 */
export const shopifyCollectionPushes = pgTable(
  'shopify_collection_pushes',
  {
    id: id(),
    tenantId: fk()
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    shopId: fk()
      .notNull()
      .references(() => shops.id, { onDelete: 'cascade' }),
    collectionId: fk().notNull(),
    revision: integer().notNull().default(1),
    claimedRevision: integer(),
    status: varchar({ length: 20 }).notNull().default('pending').$type<StockPushStatus>(),
    attempts: integer().notNull().default(0),
    nextAttemptAt: tsz().notNull().defaultNow(),
    lockedAt: tsz(),
    lastError: text(),
    imageMediaId: fk(), // última imagen subida a la tienda (no se vuelve a subir la misma)
    pushedAt: tsz(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('shopify_collection_pushes_shop_collection_uq').on(t.shopId, t.collectionId),
    index('shopify_collection_pushes_due_idx').on(t.status, t.nextAttemptAt),
    index('shopify_collection_pushes_tenant_collection_idx').on(t.tenantId, t.collectionId),
  ],
);

/**
 * Cola de envíos de clientes ERP -> Shopify: una fila por cliente (cada cliente vive en UNA tienda). Mismo
 * funcionamiento que la de productos: se envía el estado ACTUAL; uno eliminado en el ERP se elimina en la tienda.
 */
export const shopifyCustomerPushes = pgTable(
  'shopify_customer_pushes',
  {
    id: id(),
    tenantId: fk()
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    shopId: fk()
      .notNull()
      .references(() => shops.id, { onDelete: 'cascade' }),
    customerId: fk().notNull(),
    revision: integer().notNull().default(1),
    claimedRevision: integer(),
    status: varchar({ length: 20 }).notNull().default('pending').$type<StockPushStatus>(),
    attempts: integer().notNull().default(0),
    nextAttemptAt: tsz().notNull().defaultNow(),
    lockedAt: tsz(),
    lastError: text(),
    pushedAt: tsz(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('shopify_customer_pushes_customer_uq').on(t.customerId),
    index('shopify_customer_pushes_due_idx').on(t.status, t.nextAttemptAt),
    index('shopify_customer_pushes_tenant_customer_idx').on(t.tenantId, t.customerId),
  ],
);

/** Resultado de una revisión de cambios en Shopify (lo que se trajo al ERP). */
export type ShopifyPollResult = { products: number; collections: number; stock: number; customers?: number; failed: number };

/**
 * Sincronización periódica Shopify -> ERP (una fila por tienda): `cursorAt` = desde cuándo buscar cambios
 * (la importación completa o la última revisión que terminó bien). `lockedUntil` evita que dos instancias
 * de la API revisen la misma tienda a la vez.
 */
export const shopifySyncStates = pgTable(
  'shopify_sync_states',
  {
    id: id(),
    tenantId: fk()
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    shopId: fk()
      .notNull()
      .references(() => shops.id, { onDelete: 'cascade' }),
    cursorAt: tsz(),
    lockedUntil: tsz(),
    lastRunAt: tsz(),
    lastResult: jsonb().$type<ShopifyPollResult>(),
    lastError: text(),
    /** Primera carga completa de clientes (llega cuando la app recibe los permisos de clientes). */
    customersImportedAt: tsz(),
    /** Qué incluyó esa carga (ej. "v2+b2b+credit"): si ahora se puede traer más (nuevos permisos o B2B), se repite completa. */
    customersImportKey: varchar({ length: 50 }),
    ...timestamps,
  },
  (t) => [uniqueIndex('shopify_sync_states_shop_uq').on(t.shopId)],
);

/** Recursos de Shopify que se vinculan con una entidad maestra del ERP. */
export const SHOPIFY_RESOURCE_TYPES = ['PRODUCT', 'PRODUCT_VARIANT', 'INVENTORY_ITEM', 'MEDIA', 'COLLECTION'] as const;
export type ShopifyResourceType = (typeof SHOPIFY_RESOURCE_TYPES)[number];

/**
 * IDENTIDAD: qué GID tiene cada entidad maestra en cada tienda (un producto en 3 tiendas = 3 filas).
 * Evita duplicar al volver a importar y resuelve webhook -> entidad ERP.
 */
export const shopifyResourceLinks = pgTable(
  'shopify_resource_links',
  {
    id: id(),
    tenantId: fk()
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    shopId: fk()
      .notNull()
      .references(() => shops.id, { onDelete: 'cascade' }),
    resourceType: varchar({ length: 30 }).notNull().$type<ShopifyResourceType>(),
    erpId: fk().notNull(), // FK polimórfica: products.id, product_variants.id, inventory_items.id, media.id o collections.id
    shopifyGid: varchar({ length: 255 }).notNull(),
    shopifyLegacyId: fk(),
    remoteUrl: varchar({ length: 1000 }),
    syncStatus: varchar({ length: 20 }).notNull().default('synced'), // synced | pending_push | pending_pull | conflict | error
    erpVersionSynced: integer(),
    shopifyUpdatedAt: tsz(), // updatedAt de Shopify en el último pull
    syncedAt: tsz(),
    lastError: text(),
    unlinkedAt: tsz(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('shopify_resource_links_shop_gid_uq').on(t.shopId, t.shopifyGid),
    uniqueIndex('shopify_resource_links_shop_type_erp_uq').on(t.shopId, t.resourceType, t.erpId),
    index('shopify_resource_links_tenant_type_erp_idx').on(t.tenantId, t.resourceType, t.erpId),
    index('shopify_resource_links_shop_status_idx').on(t.shopId, t.syncStatus),
  ],
);

/** Cola de envíos de segmentos de clientes ERP -> Shopify (crear, editar o eliminar en su tienda). */
export const shopifySegmentPushes = pgTable(
  'shopify_segment_pushes',
  {
    id: id(),
    tenantId: fk()
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    shopId: fk()
      .notNull()
      .references(() => shops.id, { onDelete: 'cascade' }),
    segmentId: fk().notNull(),
    revision: integer().notNull().default(1),
    claimedRevision: integer(),
    status: varchar({ length: 20 }).notNull().default('pending').$type<StockPushStatus>(),
    attempts: integer().notNull().default(0),
    nextAttemptAt: tsz().notNull().defaultNow(),
    lockedAt: tsz(),
    lastError: text(),
    pushedAt: tsz(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('shopify_segment_pushes_segment_uq').on(t.segmentId),
    index('shopify_segment_pushes_due_idx').on(t.status, t.nextAttemptAt),
  ],
);

/** Cola de envíos de empresas ERP -> Shopify: una fila por empresa; se envía su estado ACTUAL (sucursales, contactos, permisos). */
export const shopifyCompanyPushes = pgTable(
  'shopify_company_pushes',
  {
    id: id(),
    tenantId: fk()
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    shopId: fk()
      .notNull()
      .references(() => shops.id, { onDelete: 'cascade' }),
    companyId: fk().notNull(),
    revision: integer().notNull().default(1),
    claimedRevision: integer(),
    status: varchar({ length: 20 }).notNull().default('pending').$type<StockPushStatus>(),
    attempts: integer().notNull().default(0),
    nextAttemptAt: tsz().notNull().defaultNow(),
    lockedAt: tsz(),
    lastError: text(),
    pushedAt: tsz(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('shopify_company_pushes_company_uq').on(t.companyId),
    index('shopify_company_pushes_due_idx').on(t.status, t.nextAttemptAt),
  ],
);
