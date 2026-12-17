import { sql } from 'drizzle-orm';
import { index, integer, pgTable, text, uniqueIndex, varchar } from 'drizzle-orm/pg-core';
import { fk, id, timestamps, tsz } from '../../shared/database/columns.js';
import { tenants, users } from '../identity/identity.schema.js';
import { shops } from '../shops/shops.schema.js';

/**
 * Segmentos de clientes (Shopify > Clientes > Segmentos). Cada uno vive en UNA tienda y se sincroniza con ella;
 * shop_id null = segmento solo del ERP (sobre todos los clientes). `query` es la condición WHERE de Shopify.
 */
export const customerSegments = pgTable(
  'customer_segments',
  {
    id: id(),
    tenantId: fk()
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    shopId: fk().references(() => shops.id, { onDelete: 'cascade' }),
    shopifyGid: varchar({ length: 255 }),
    name: varchar({ length: 255 }).notNull(),
    query: text().notNull(),
    /** Persona que lo creó en el ERP (null = vino de Shopify). */
    createdByUserId: fk().references(() => users.id, { onDelete: 'set null' }),
    origin: varchar({ length: 10 }).notNull().$type<'SHOPIFY' | 'ERP'>(),
    /** Segment.creationDate / lastEditDate de Shopify (o del ERP si no vino de allí). */
    createdOn: tsz().notNull().defaultNow(),
    editedOn: tsz(),
    shopifyUpdatedAt: tsz(),
    version: integer().notNull().default(1),
    deletedAt: tsz(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('customer_segments_shop_gid_uq').on(t.shopId, t.shopifyGid).where(sql`${t.shopifyGid} is not null`),
    // Shopify exige nombres únicos por tienda.
    uniqueIndex('customer_segments_name_uq')
      .on(t.tenantId, sql`coalesce(${t.shopId}, 0)`, sql`lower(${t.name})`)
      .where(sql`${t.deletedAt} is null`),
    index('customer_segments_tenant_idx').on(t.tenantId, t.deletedAt),
  ],
);
