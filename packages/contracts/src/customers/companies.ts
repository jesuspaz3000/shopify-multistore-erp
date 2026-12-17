import { z } from 'zod';
import { paginationQuerySchema } from '../common/index.js';
import type { ShopifyPushStatus } from '../inventory/index.js';

// ---------- Empresas (Shopify B2B: Company, CompanyLocation, CompanyContact) ----------

/**
 * Condiciones de pago de Shopify (PaymentTermsTemplate): son las mismas en todas las tiendas.
 * "Fecha fija" no se ofrece: en una sucursal no tiene fecha.
 */
export const PAYMENT_TERMS_TEMPLATES = [
  { gid: 'gid://shopify/PaymentTermsTemplate/1', label: 'Pago al recibir' },
  { gid: 'gid://shopify/PaymentTermsTemplate/9', label: 'Pago al preparar el pedido' },
  { gid: 'gid://shopify/PaymentTermsTemplate/2', label: 'Neto 7 días' },
  { gid: 'gid://shopify/PaymentTermsTemplate/3', label: 'Neto 15 días' },
  { gid: 'gid://shopify/PaymentTermsTemplate/4', label: 'Neto 30 días' },
  { gid: 'gid://shopify/PaymentTermsTemplate/8', label: 'Neto 45 días' },
  { gid: 'gid://shopify/PaymentTermsTemplate/5', label: 'Neto 60 días' },
  { gid: 'gid://shopify/PaymentTermsTemplate/6', label: 'Neto 90 días' },
] as const;
export type PaymentTermsTemplateGid = (typeof PAYMENT_TERMS_TEMPLATES)[number]['gid'];

/** "Sin condiciones de pago" si no tiene (o si Shopify trae una que el ERP no conoce, se muestra tal cual). */
export const paymentTermsLabel = (gid: string | null): string =>
  gid ? (PAYMENT_TERMS_TEMPLATES.find((t) => t.gid === gid)?.label ?? 'Condiciones de pago de Shopify') : 'Sin condiciones de pago';

/** Roles de Shopify para los contactos en una sucursal (cada empresa tiene los suyos, con estos nombres). */
export const COMPANY_ROLE_ORDERING = 'Ordering only';
export const COMPANY_ROLE_ADMIN = 'Location admin';
export const companyRoleLabel = (role: string): string =>
  role === COMPANY_ROLE_ORDERING ? 'Solo pedidos' : role === COMPANY_ROLE_ADMIN ? 'Administrador de sucursal' : role;

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Máximo ${max} caracteres`)
    .nullish()
    .transform((v) => v || null);

const E164 = /^\+[1-9]\d{6,14}$/;
const phone = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s().-]/g, ''))
  .pipe(z.union([z.literal(''), z.string().regex(E164, 'Usa el formato internacional: + código de país y número (ej. +51987654321)')]))
  .nullish()
  .transform((v) => v || null);

const id = z.number().int().positive();

/** Dirección de una sucursal (CompanyAddressInput). */
export const companyAddressSchema = z.object({
  recipient: text(255),
  firstName: text(100),
  lastName: text(100),
  address1: z.string().trim().min(1, 'Escribe la dirección').max(255),
  address2: text(255),
  city: text(100),
  /** Nombre de la región (se muestra). */
  province: text(100),
  /** Código de región de Shopify (ej. ON): obligatorio en algunos países. */
  zoneCode: text(10),
  zip: text(20),
  countryCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/, 'Elige el país'),
  phone,
});
export type CompanyAddressInput = z.input<typeof companyAddressSchema>;
export type CompanyAddress = z.output<typeof companyAddressSchema>;

export const MAX_COMPANY_CONTACTS = 50;

/** Sucursal (CompanyLocation) con su configuración de pago, impuestos y los clientes que compran para ella. */
export const companyLocationInputSchema = z.object({
  name: z.string().trim().min(1, 'Escribe el nombre de la sucursal').max(255),
  externalId: text(100),
  phone,
  note: text(5000),
  shippingAddress: companyAddressSchema.nullable().default(null),
  /** La dirección de facturación es la misma que la de envío. */
  billingSameAsShipping: z.boolean().default(true),
  billingAddress: companyAddressSchema.nullable().default(null),
  paymentTermsTemplateGid: z
    .enum(PAYMENT_TERMS_TEMPLATES.map((t) => t.gid) as [PaymentTermsTemplateGid, ...PaymentTermsTemplateGid[]])
    .nullable()
    .default(null),
  /** Enviar todos los pedidos como borradores para revisar (si no, se envían automáticamente). */
  checkoutToDraft: z.boolean().default(false),
  /** Permitir a los clientes enviar a cualquier dirección de un solo uso. */
  editableShippingAddress: z.boolean().default(false),
  taxRegistrationId: text(100),
  /** true = no recaudar impuestos. */
  taxExempt: z.boolean().default(false),
  /** Clientes que pueden hacer pedidos para la sucursal (quedan como contactos de la empresa). */
  contactCustomerIds: z
    .array(id)
    .max(MAX_COMPANY_CONTACTS)
    .default([])
    .transform((ids) => [...new Set(ids)]),
});
export type CompanyLocationInput = z.input<typeof companyLocationInputSchema>;
export type CompanyLocationData = z.output<typeof companyLocationInputSchema>;

const companyFields = {
  name: z.string().trim().min(1, 'Escribe el nombre de la empresa').max(255),
  externalId: text(100),
  note: text(5000),
};

export const companyCreateSchema = z.object({
  /** Tienda donde se crea (y se envía); null = solo en el ERP. */
  shopId: id.nullable(),
  ...companyFields,
  /** Contacto principal: un cliente (puede hacer pedidos en la primera sucursal). */
  mainContactCustomerId: id.nullable().default(null),
  /** Primera sucursal (sin nombre: el de la empresa). */
  location: companyLocationInputSchema.extend({ name: z.string().trim().max(255).default('') }),
});
export type CompanyCreateInput = z.input<typeof companyCreateSchema>;
export type CompanyCreateData = z.output<typeof companyCreateSchema>;

export const companyUpdateSchema = z.object({
  version: id,
  ...companyFields,
  mainContactCustomerId: id.nullable(),
  /** Todos los clientes de la empresa (quitar uno le quita sus permisos en las sucursales). */
  contactCustomerIds: z
    .array(id)
    .max(MAX_COMPANY_CONTACTS)
    .transform((ids) => [...new Set(ids)]),
});
export type CompanyUpdateInput = z.input<typeof companyUpdateSchema>;
export type CompanyUpdateData = z.output<typeof companyUpdateSchema>;

/** Crear o editar una sucursal: con la versión de la empresa (otra persona pudo cambiarla). */
export const companyLocationSaveSchema = companyLocationInputSchema.extend({ version: id });
export type CompanyLocationSaveInput = z.input<typeof companyLocationSaveSchema>;
export type CompanyLocationSaveData = z.output<typeof companyLocationSaveSchema>;

export const COMPANY_SORTS = ['name', '-name', 'orders', '-orders', 'spent', '-spent'] as const;

export const companiesQuerySchema = paginationQuerySchema.extend({
  shop: z
    .string()
    .trim()
    .max(100)
    .regex(/^[a-z0-9-]+$/)
    .optional()
    .catch(undefined),
  sort: z.enum(COMPANY_SORTS).default('name').catch('name'),
});
export type CompaniesQuery = z.output<typeof companiesQuerySchema>;

export const companyBulkDeleteSchema = z.object({
  ids: z
    .array(id)
    .min(1)
    .max(250)
    .transform((ids) => [...new Set(ids)]),
});

/** Fila de la lista de empresas, como en Shopify. */
export type CompanyListItem = {
  id: number;
  name: string;
  externalId: string | null;
  /** Puede hacer pedidos: algún cliente tiene permiso en alguna sucursal ("Aprobado"). */
  approved: boolean;
  locationsCount: number;
  mainContact: { customerId: number; name: string } | null;
  ordersCount: number;
  totalSpent: string;
  currency: string | null;
  shop: { id: number; name: string } | null;
};

export type CompanyContactView = {
  /** company_contacts.id */
  id: number;
  customerId: number;
  name: string;
  email: string | null;
  isMain: boolean;
  title: string | null;
};

export type CompanyLocationView = {
  id: number;
  name: string;
  externalId: string | null;
  phone: string | null;
  note: string | null;
  shippingAddress: CompanyAddress | null;
  billingAddress: CompanyAddress | null;
  billingSameAsShipping: boolean;
  paymentTermsTemplateGid: string | null;
  checkoutToDraft: boolean;
  editableShippingAddress: boolean;
  taxRegistrationId: string | null;
  taxExempt: boolean;
  ordersCount: number;
  totalSpent: string;
  /** Clientes con permiso en la sucursal y su rol (ej. "Ordering only"). */
  contacts: { customerId: number; name: string; role: string }[];
};

export type CompanyResponse = CompanyListItem & {
  note: string | null;
  customerSince: string | null;
  createdAt: string;
  version: number;
  locations: CompanyLocationView[];
  contacts: CompanyContactView[];
  /** Envío a Shopify (null = solo en el ERP, o llegó de Shopify y no se cambió). */
  shopify: { status: ShopifyPushStatus; message: string | null; pushedAt: string | null } | null;
};

/** "Sin condiciones de pago · Enviar pedidos automáticamente" (resumen de una sucursal). */
export const locationSummary = (l: Pick<CompanyLocationView, 'paymentTermsTemplateGid' | 'checkoutToDraft'>): string =>
  `${paymentTermsLabel(l.paymentTermsTemplateGid)} · ${l.checkoutToDraft ? 'Enviar pedidos como borradores' : 'Enviar pedidos automáticamente'}`;
