import { sql } from 'drizzle-orm';
import { boolean, index, integer, jsonb, numeric, pgTable, text, uniqueIndex, varchar } from 'drizzle-orm/pg-core';
import { fk, id, timestamps, tsz } from '../../shared/database/columns.js';
import { tenants, users } from '../identity/identity.schema.js';
import { shops } from '../shops/shops.schema.js';
import { customers } from './customers.schema.js';

// Shopify B2B y crédito en tienda (sección 6 del modelado). Empresas, sucursales y contactos se editan en el ERP
// y se envían a su tienda (cola shopify_company_pushes); sin tienda (shop_id null) viven solo en el ERP.
// Lo que se quita en el ERP queda con deleted_at hasta que se quite en Shopify.

/** Dirección de facturación o envío de una ubicación de empresa (CompanyAddress). */
export type CompanyAddressData = {
  recipient: string | null;
  firstName: string | null;
  lastName: string | null;
  companyName: string | null;
  address1: string | null;
  address2: string | null;
  city: string | null;
  province: string | null;
  zoneCode: string | null;
  zip: string | null;
  countryCode: string | null;
  phone: string | null;
};

/**
 * Empresa (Company). Contacto principal: main_contact_id (company_contacts.id); main_contact_gid es el que tiene
 * Shopify (al importar se resuelve a main_contact_id).
 */
export const companies = pgTable(
  'companies',
  {
    id: id(),
    tenantId: fk()
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    /** null = solo en el ERP. */
    shopId: fk().references(() => shops.id, { onDelete: 'cascade' }),
    /** null = aún no llegó a Shopify (o solo del ERP). */
    shopifyGid: varchar({ length: 100 }),
    name: varchar({ length: 255 }).notNull(),
    externalId: varchar({ length: 100 }),
    note: text(),
    customerSince: tsz(),
    mainContactGid: varchar({ length: 100 }),
    mainContactId: fk(),
    origin: varchar({ length: 10 }).notNull().default('SHOPIFY').$type<'SHOPIFY' | 'ERP'>(),
    createdByUserId: fk().references(() => users.id, { onDelete: 'set null' }),
    /** Pedidos y total gastado (de Shopify: el ERP aún no tiene pedidos B2B). */
    ordersCount: integer().notNull().default(0),
    totalSpent: numeric({ precision: 18, scale: 4 }).notNull().default('0'),
    currencyCode: varchar({ length: 3 }),
    version: integer().notNull().default(1),
    deletedAt: tsz(),
    shopifyCreatedAt: tsz(),
    shopifyUpdatedAt: tsz(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('companies_shop_gid_uq').on(t.shopId, t.shopifyGid).where(sql`${t.shopifyGid} is not null`),
    index('companies_tenant_idx').on(t.tenantId),
  ],
);

/** Ubicación de una empresa (CompanyLocation): sucursal con sus direcciones. */
export const companyLocations = pgTable(
  'company_locations',
  {
    id: id(),
    tenantId: fk()
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    shopId: fk().references(() => shops.id, { onDelete: 'cascade' }),
    companyId: fk()
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    shopifyGid: varchar({ length: 100 }),
    name: varchar({ length: 255 }).notNull(),
    externalId: varchar({ length: 100 }),
    phone: varchar({ length: 50 }),
    locale: varchar({ length: 20 }),
    currencyCode: varchar({ length: 3 }),
    note: text(),
    billingAddress: jsonb().$type<CompanyAddressData>(),
    shippingAddress: jsonb().$type<CompanyAddressData>(),
    /** Condiciones de pago (PaymentTermsTemplate de Shopify); null = sin condiciones. */
    paymentTermsTemplateGid: varchar({ length: 100 }),
    /** Enviar todos los pedidos como borradores para revisar (BuyerExperienceConfiguration.checkoutToDraft). */
    checkoutToDraft: boolean().notNull().default(false),
    /** Permitir enviar a cualquier dirección de un solo uso. */
    editableShippingAddress: boolean().notNull().default(false),
    taxRegistrationId: varchar({ length: 100 }),
    /** true = no recaudar impuestos. */
    taxExempt: boolean().notNull().default(false),
    ordersCount: integer().notNull().default(0),
    totalSpent: numeric({ precision: 18, scale: 4 }).notNull().default('0'),
    deletedAt: tsz(),
    shopifyCreatedAt: tsz(),
    shopifyUpdatedAt: tsz(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('company_locations_shop_gid_uq').on(t.shopId, t.shopifyGid).where(sql`${t.shopifyGid} is not null`),
    index('company_locations_company_idx').on(t.companyId),
  ],
);

/** Contacto de una empresa (CompanyContact): un cliente que compra a nombre de ella. */
export const companyContacts = pgTable(
  'company_contacts',
  {
    id: id(),
    tenantId: fk()
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    shopId: fk().references(() => shops.id, { onDelete: 'cascade' }),
    companyId: fk()
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    customerId: fk()
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    shopifyGid: varchar({ length: 100 }),
    title: varchar({ length: 255 }),
    locale: varchar({ length: 20 }),
    deletedAt: tsz(),
    shopifyCreatedAt: tsz(),
    shopifyUpdatedAt: tsz(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('company_contacts_shop_gid_uq').on(t.shopId, t.shopifyGid).where(sql`${t.shopifyGid} is not null`),
    uniqueIndex('company_contacts_company_customer_uq').on(t.companyId, t.customerId).where(sql`${t.deletedAt} is null`),
    index('company_contacts_customer_idx').on(t.customerId),
    index('company_contacts_company_idx').on(t.companyId),
  ],
);

/** Permiso de un contacto en una ubicación (CompanyContactRoleAssignment), ej. "Ordering only". */
export const companyContactRoleAssignments = pgTable(
  'company_contact_role_assignments',
  {
    id: id(),
    tenantId: fk()
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    contactId: fk()
      .notNull()
      .references(() => companyContacts.id, { onDelete: 'cascade' }),
    locationId: fk()
      .notNull()
      .references(() => companyLocations.id, { onDelete: 'cascade' }),
    shopifyGid: varchar({ length: 100 }),
    /** Rol de Shopify (se resuelve por nombre al enviar: cada empresa tiene los suyos). */
    roleGid: varchar({ length: 100 }),
    roleName: varchar({ length: 100 }).notNull(),
    deletedAt: tsz(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('company_contact_roles_contact_gid_uq').on(t.contactId, t.shopifyGid).where(sql`${t.shopifyGid} is not null`),
    uniqueIndex('company_contact_roles_contact_location_uq').on(t.contactId, t.locationId).where(sql`${t.deletedAt} is null`),
    index('company_contact_roles_location_idx').on(t.locationId),
  ],
);

/** Crédito en tienda del cliente (StoreCreditAccount): uno por moneda. */
export const customerStoreCreditAccounts = pgTable(
  'customer_store_credit_accounts',
  {
    id: id(),
    tenantId: fk()
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    shopId: fk()
      .notNull()
      .references(() => shops.id, { onDelete: 'cascade' }),
    customerId: fk()
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    shopifyGid: varchar({ length: 100 }).notNull(),
    balance: numeric({ precision: 18, scale: 4 }).notNull(),
    currencyCode: varchar({ length: 3 }).notNull(),
    shopifyCreatedAt: tsz(),
    ...timestamps,
  },
  (t) => [uniqueIndex('customer_store_credit_shop_gid_uq').on(t.shopId, t.shopifyGid), index('customer_store_credit_customer_idx').on(t.customerId)],
);
