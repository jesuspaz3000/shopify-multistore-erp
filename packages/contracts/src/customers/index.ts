import { z } from 'zod';
import { paginationQuerySchema } from '../common/index.js';
import type { ShopifyPushStatus } from '../inventory/index.js';

// ---------- Clientes (espejo de los Customer de cada tienda Shopify) ----------

/** Customer.state: cuenta de cliente en la tienda online. */
export const CUSTOMER_STATES = ['ENABLED', 'DISABLED', 'INVITED', 'DECLINED'] as const;
export type CustomerState = (typeof CUSTOMER_STATES)[number];

/** Suscripción por email (CustomerEmailAddress.marketingState). */
export const EMAIL_MARKETING_STATES = ['SUBSCRIBED', 'NOT_SUBSCRIBED', 'PENDING', 'UNSUBSCRIBED', 'REDACTED', 'INVALID'] as const;
export type EmailMarketingState = (typeof EMAIL_MARKETING_STATES)[number];

/** Suscripción por SMS (CustomerPhoneNumber.smsMarketingConsent.state; NEVER_SUBSCRIBED se guarda como NOT_SUBSCRIBED). */
export const SMS_MARKETING_STATES = ['SUBSCRIBED', 'NOT_SUBSCRIBED', 'PENDING', 'UNSUBSCRIBED', 'REDACTED'] as const;
export type SmsMarketingState = (typeof SMS_MARKETING_STATES)[number];

/** Teléfono en formato internacional E.164 (lo que exige Shopify): +51987654321. */
export const E164 = /^\+[1-9]\d{6,14}$/;
const PHONE_MESSAGE = 'Usa el formato internacional: + código de país y número, sin espacios (ej. +51987654321)';

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

const phoneSchema = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s().-]/g, ''))
  .pipe(z.union([z.literal(''), z.string().regex(E164, PHONE_MESSAGE)]))
  .nullish()
  .transform((v) => v || null);

export const customerAddressSchema = z.object({
  /** Dirección ya guardada (al editar); sin id = nueva. */
  id: z.number().int().positive().optional(),
  firstName: text(100),
  lastName: text(100),
  company: text(255),
  address1: text(255),
  address2: text(255),
  city: text(100),
  /** Nombre de la región/provincia (se muestra). */
  province: text(100),
  /** Código de región de Shopify (ej. ON, CA-ON): obligatorio en algunos países. */
  provinceCode: text(10),
  countryCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/, 'Elige el país')
    .nullish()
    .transform((v) => v || null),
  zip: text(20),
  phone: phoneSchema,
  isDefault: z.boolean().default(false),
});
export type CustomerAddressInput = z.input<typeof customerAddressSchema>;
export type CustomerAddressData = z.output<typeof customerAddressSchema>;

export const MAX_CUSTOMER_ADDRESSES = 20;
export const MAX_CUSTOMER_TAGS = 50;

export const customerInputSchema = z
  .object({
    /** Tienda donde vive el cliente (solo al crear; null = cliente solo del ERP). */
    shopId: z.number().int().positive().nullish().transform((v) => v ?? null),
    firstName: text(100),
    lastName: text(100),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .pipe(z.union([z.literal(''), z.email('Email inválido').max(255)]))
      .nullish()
      .transform((v) => v || null),
    phone: phoneSchema,
    locale: text(20),
    note: text(5000),
    tags: z
      .array(z.string().trim().min(1).max(255))
      .max(MAX_CUSTOMER_TAGS, `Máximo ${MAX_CUSTOMER_TAGS} etiquetas`)
      .default([])
      .transform((tags) => [...new Map(tags.map((t) => [t.toLowerCase(), t])).values()]),
    /** true = no se le cobran impuestos. */
    taxExempt: z.boolean().default(false),
    /** Acepta recibir marketing por email / SMS. */
    emailMarketing: z.boolean().default(false),
    smsMarketing: z.boolean().default(false),
    addresses: z.array(customerAddressSchema).max(MAX_CUSTOMER_ADDRESSES, `Máximo ${MAX_CUSTOMER_ADDRESSES} direcciones`).default([]),
    /** Versión que se editó (al guardar): si otra persona guardó antes, 409. */
    version: z.number().int().positive().optional(),
  })
  .superRefine((c, ctx) => {
    if (!c.firstName && !c.lastName && !c.email && !c.phone) {
      ctx.addIssue({ code: 'custom', path: ['firstName'], message: 'Escribe al menos el nombre, el apellido, el email o el teléfono' });
    }
    if (c.emailMarketing && !c.email) ctx.addIssue({ code: 'custom', path: ['email'], message: 'Para suscribirlo por email, escribe su email' });
    if (c.smsMarketing && !c.phone) ctx.addIssue({ code: 'custom', path: ['phone'], message: 'Para suscribirlo por SMS, escribe su teléfono' });
    if (c.addresses.filter((a) => a.isDefault).length > 1) {
      ctx.addIssue({ code: 'custom', path: ['addresses'], message: 'Solo una dirección puede ser la predeterminada' });
    }
    c.addresses.forEach((a, i) => {
      if (!a.address1 && !a.city && !a.countryCode) {
        ctx.addIssue({ code: 'custom', path: ['addresses', i, 'address1'], message: 'Escribe la dirección, la ciudad o el país' });
      }
    });
  });
export type CustomerInput = z.input<typeof customerInputSchema>;
export type CustomerData = z.output<typeof customerInputSchema>;

export const customersQuerySchema = paginationQuerySchema.extend({
  /** Handle de una tienda: solo sus clientes. Sin él: los de todas las tiendas (y los del ERP). */
  shop: z
    .string()
    .trim()
    .max(100)
    .regex(/^[a-z0-9-]+$/)
    .optional()
    .catch(undefined),
});
export type CustomersQuery = z.output<typeof customersQuerySchema>;

export const customerBulkDeleteSchema = z.object({
  ids: z
    .array(z.number().int().positive())
    .min(1)
    .max(250)
    .transform((ids) => [...new Set(ids)]),
});

/** Fila de la lista de clientes, como en Shopify. */
export type CustomerListItem = {
  id: number;
  displayName: string;
  email: string | null;
  phone: string | null;
  emailMarketingState: EmailMarketingState | null;
  /** Ciudad y país de la dirección predeterminada. */
  city: string | null;
  province: string | null;
  countryCode: string | null;
  numberOfOrders: number;
  amountSpent: string;
  currency: string;
  hasNote: boolean;
  /** Tienda donde vive (null = solo en el ERP). */
  shop: { id: number; name: string } | null;
};

export type CustomerAddress = Omit<CustomerAddressData, 'id'> & { id: number };

/** Envío del cliente a su tienda Shopify (null = solo en el ERP, o llegó de Shopify y no se cambió). */
export type CustomerShopifySync = { status: ShopifyPushStatus; message: string | null; pushedAt: string | null };

export type CustomerResponse = {
  id: number;
  displayName: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  locale: string | null;
  note: string | null;
  tags: string[];
  taxExempt: boolean;
  state: CustomerState;
  verifiedEmail: boolean;
  emailMarketingState: EmailMarketingState | null;
  smsMarketingState: SmsMarketingState | null;
  addresses: CustomerAddress[];
  numberOfOrders: number;
  amountSpent: string;
  currency: string;
  shop: { id: number; name: string; connected: boolean } | null;
  /** Está en Shopify (vinculado a un Customer de la tienda). */
  linked: boolean;
  shopify: CustomerShopifySync | null;
  version: number;
  createdAt: string;
  updatedAt: string;
};

/** "Ana Pérez", o el email / teléfono si no tiene nombre (como Shopify). */
export function customerDisplayName(c: { firstName?: string | null; lastName?: string | null; email?: string | null; phone?: string | null }): string {
  return [c.firstName, c.lastName].filter(Boolean).join(' ') || c.email || c.phone || 'Cliente sin nombre';
}
