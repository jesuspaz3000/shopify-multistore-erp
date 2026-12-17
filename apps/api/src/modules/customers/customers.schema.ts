import type { CommentRef, CustomerState, EmailMarketingState, SmsMarketingState } from '@erp/contracts';
import { boolean, index, integer, jsonb, numeric, pgTable, text, uniqueIndex, varchar } from 'drizzle-orm/pg-core';
import { fk, id, timestamps, tsz } from '../../shared/database/columns.js';
import { tenants, users } from '../identity/identity.schema.js';
import { shops } from '../shops/shops.schema.js';

// Clientes de las tiendas (sección 6 del modelado). Datos transaccionales POR TIENDA: cada Customer de
// Shopify es una fila con su shop_id + shopify_gid; la misma persona en 3 tiendas se une en customer_profiles.

/** Ficha única de la persona en el ERP (se une por email y, si no tiene, por teléfono). */
export const customerProfiles = pgTable(
  'customer_profiles',
  {
    id: id(),
    tenantId: fk()
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    primaryEmail: varchar({ length: 255 }), // en minúsculas
    primaryPhone: varchar({ length: 50 }), // E.164
    firstName: varchar({ length: 100 }),
    lastName: varchar({ length: 100 }),
    taxId: varchar({ length: 50 }),
    mergeMethod: varchar({ length: 20 }).notNull().default('auto_email'), // auto_email | auto_phone | manual
    lifetimeOrders: integer().notNull().default(0),
    lifetimeSpent: numeric({ precision: 18, scale: 4 }).notNull().default('0'), // en tenants.reporting_currency
    ...timestamps,
  },
  (t) => [
    index('customer_profiles_tenant_email_idx').on(t.tenantId, t.primaryEmail),
    index('customer_profiles_tenant_phone_idx').on(t.tenantId, t.primaryPhone),
    index('customer_profiles_tenant_tax_idx').on(t.tenantId, t.taxId),
  ],
);

/** Customer de UNA tienda (espejo de Shopify). shop_id NULL = cliente creado solo en el ERP. */
export const customers = pgTable(
  'customers',
  {
    id: id(),
    tenantId: fk()
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    customerProfileId: fk().references(() => customerProfiles.id, { onDelete: 'set null' }),
    shopId: fk().references(() => shops.id, { onDelete: 'cascade' }),
    shopifyGid: varchar({ length: 255 }),
    shopifyLegacyId: fk(),
    email: varchar({ length: 255 }),
    phone: varchar({ length: 50 }),
    firstName: varchar({ length: 100 }),
    lastName: varchar({ length: 100 }),
    displayName: varchar({ length: 255 }).notNull(),
    locale: varchar({ length: 20 }),
    state: varchar({ length: 20 }).notNull().default('DISABLED').$type<CustomerState>(),
    verifiedEmail: boolean().notNull().default(false),
    taxExempt: boolean().notNull().default(false),
    taxExemptions: text().array(),
    tags: text().array().notNull().default([]),
    note: text(),
    numberOfOrders: integer().notNull().default(0),
    amountSpent: numeric({ precision: 18, scale: 4 }).notNull().default('0'),
    amountSpentCurrency: varchar({ length: 3 }).notNull(),
    defaultAddressId: fk(), // FK lógica a customer_addresses.id
    shopifyUpdatedAt: tsz(),
    version: integer().notNull().default(1),
    deletedAt: tsz(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('customers_shop_gid_uq').on(t.shopId, t.shopifyGid),
    index('customers_tenant_shop_idx').on(t.tenantId, t.shopId),
    index('customers_tenant_email_idx').on(t.tenantId, t.email),
    index('customers_tenant_profile_idx').on(t.tenantId, t.customerProfileId),
    index('customers_tenant_deleted_idx').on(t.tenantId, t.deletedAt),
  ],
);

/** Customer.defaultEmailAddress.marketingState. */
export const customerEmailMarketingConsent = pgTable('customer_email_marketing_consent', {
  customerId: fk()
    .primaryKey()
    .references(() => customers.id, { onDelete: 'cascade' }),
  tenantId: fk()
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  marketingState: varchar({ length: 20 }).notNull().$type<EmailMarketingState>(),
  marketingOptInLevel: varchar({ length: 20 }), // SINGLE_OPT_IN | CONFIRMED_OPT_IN | UNKNOWN
  consentUpdatedAt: tsz(),
});

/** Customer.defaultPhoneNumber.smsMarketingConsent. */
export const customerSmsMarketingConsent = pgTable('customer_sms_marketing_consent', {
  customerId: fk()
    .primaryKey()
    .references(() => customers.id, { onDelete: 'cascade' }),
  tenantId: fk()
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  marketingState: varchar({ length: 20 }).notNull().$type<SmsMarketingState>(),
  marketingOptInLevel: varchar({ length: 20 }),
  consentCollectedFrom: varchar({ length: 20 }), // SHOPIFY | OTHER
  consentUpdatedAt: tsz(),
});

/** Customer.addressesV2. La predeterminada se marca en customers.default_address_id. */
export const customerAddresses = pgTable(
  'customer_addresses',
  {
    id: id(),
    tenantId: fk()
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    customerId: fk()
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    shopifyGid: varchar({ length: 255 }), // gid://shopify/MailingAddress/...
    firstName: varchar({ length: 100 }),
    lastName: varchar({ length: 100 }),
    company: varchar({ length: 255 }),
    address1: varchar({ length: 255 }),
    address2: varchar({ length: 255 }),
    city: varchar({ length: 100 }),
    province: varchar({ length: 100 }),
    provinceCode: varchar({ length: 10 }),
    country: varchar({ length: 100 }),
    countryCode: varchar({ length: 2 }),
    zip: varchar({ length: 20 }),
    phone: varchar({ length: 50 }),
  },
  (t) => [index('customer_addresses_tenant_customer_idx').on(t.tenantId, t.customerId)],
);

/**
 * Comentarios internos del equipo sobre el cliente (cronología, como en Shopify). Solo los ven los usuarios
 * del ERP: no se envían a Shopify (la Admin API no expone los comentarios de la cronología).
 */
export const customerComments = pgTable(
  'customer_comments',
  {
    id: id(),
    tenantId: fk()
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    customerId: fk()
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    userId: fk().references(() => users.id, { onDelete: 'set null' }),
    body: text().notNull(),
    /** @empleados y #clientes/productos/variantes del texto (se muestran como enlaces). */
    refs: jsonb().$type<CommentRef[]>().notNull().default([]),
    ...timestamps,
  },
  (t) => [index('customer_comments_customer_idx').on(t.customerId, t.createdAt)],
);

/** Archivos adjuntos a un comentario (en el almacenamiento de archivos, con clave generada por el servidor). */
export const customerCommentAttachments = pgTable(
  'customer_comment_attachments',
  {
    id: id(),
    tenantId: fk()
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    commentId: fk()
      .notNull()
      .references(() => customerComments.id, { onDelete: 'cascade' }),
    fileName: varchar({ length: 255 }).notNull(),
    contentType: varchar({ length: 100 }).notNull(),
    size: integer().notNull(),
    storageKey: varchar({ length: 500 }).notNull(),
    createdAt: tsz().notNull().defaultNow(),
  },
  (t) => [index('customer_comment_attachments_comment_idx').on(t.commentId)],
);
