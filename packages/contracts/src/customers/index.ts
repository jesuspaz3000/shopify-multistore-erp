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
  /** Nota (recortada) para las tablas que la muestran (segmentos). */
  note: string | null;
  /** Tienda donde vive (null = solo en el ERP). */
  shop: { id: number; name: string } | null;
};

export type CustomerAddress = Omit<CustomerAddressData, 'id'> & { id: number };

/** Envío del cliente a su tienda Shopify (null = solo en el ERP, o llegó de Shopify y no se cambió). */
export type CustomerShopifySync = { status: ShopifyPushStatus; message: string | null; pushedAt: string | null };

/** Empresa (Shopify B2B) de la que el cliente es contacto, con sus permisos por ubicación. */
export type CustomerCompany = {
  id: number;
  name: string;
  /** Es el contacto principal de la empresa. */
  isMainContact: boolean;
  title: string | null;
  /** Permisos: el rol del contacto en cada ubicación (ej. "Ordering only"). */
  permissions: { location: string; role: string }[];
};

/** Saldo de crédito en tienda (una cuenta por moneda). */
export type CustomerStoreCredit = { amount: string; currency: string };

/** Un hecho de la cronología del cliente (como la de Shopify). */
export type CustomerTimelineEvent = {
  at: string;
  /**
   * CREATED/UPDATED: en el ERP (user = quién). IMPORTED: se trajo de Shopify. PUSHED: último envío a Shopify.
   * COMMENT: comentario interno del equipo.
   */
  kind: 'CREATED' | 'UPDATED' | 'IMPORTED' | 'PUSHED' | 'COMMENT';
  user: string | null;
  /** Solo en COMMENT. `mine`: lo escribió quien mira (puede borrarlo). */
  comment?: CustomerCommentView;
};

/** A qué puede apuntar un comentario: @empleado o #cliente/#producto/#variante. */
export const COMMENT_REF_TYPES = ['user', 'customer', 'product', 'variant'] as const;
export type CommentRefType = (typeof COMMENT_REF_TYPES)[number];

/**
 * Referencia dentro del texto: el comentario contiene `@label` (user) o `#label` (el resto) tal cual,
 * y se muestra como enlace. `productId`: producto de una variante (para enlazar su página).
 */
export type CommentRef = { type: CommentRefType; id: number; label: string; productId?: number };

export type CommentAttachment = { id: number; name: string; contentType: string; size: number; isImage: boolean };

export type CustomerCommentView = { id: number; body: string; mine: boolean; refs: CommentRef[]; attachments: CommentAttachment[] };

/** Marca con la que aparece la referencia en el texto. */
export const commentRefText = (r: Pick<CommentRef, 'type' | 'label'>) => `${r.type === 'user' ? '@' : '#'}${r.label}`;

export const MAX_COMMENT_ATTACHMENTS = 5;
export const COMMENT_ATTACHMENT_MAX_BYTES = 20 * 1024 * 1024;
/** Tipos que se aceptan como adjunto (el servidor verifica el contenido real). */
export const COMMENT_ATTACHMENT_ACCEPT = '.jpg,.jpeg,.png,.gif,.webp,.pdf,.txt,.csv,.docx,.xlsx,.pptx';

/** Opción de los buscadores @ y #. `detail`: línea secundaria (email, SKU...). */
export type CommentRefOption = { id: number; label: string; detail: string | null; productId?: number };

export const MAX_CUSTOMER_COMMENT = 5000;

/** Comentario interno sobre el cliente (solo lo ve el equipo; no va a Shopify). */
export const commentRefSchema = z.object({
  type: z.enum(COMMENT_REF_TYPES),
  id: z.number().int().positive(),
  label: z.string().trim().min(1).max(255),
  productId: z.number().int().positive().optional(),
});

/** Texto (puede ir vacío si lleva adjuntos) y referencias; los archivos van aparte (multipart). */
export const customerCommentSchema = z.object({
  body: z.string().trim().max(MAX_CUSTOMER_COMMENT, `Máximo ${MAX_CUSTOMER_COMMENT} caracteres`),
  refs: z.array(commentRefSchema).max(50).default([]),
});
export type CustomerCommentInput = z.infer<typeof customerCommentSchema>;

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
  /** Lo más reciente primero (hasta 50). */
  timeline: CustomerTimelineEvent[];
  /** Empresas (B2B) de las que es contacto, según Shopify. */
  companies: CustomerCompany[];
  /** Crédito en tienda; null si la app aún no puede leerlo (falta read_store_credit_accounts) o es solo del ERP. */
  storeCredit: CustomerStoreCredit[] | null;
};

/** "Ana Pérez", o el email / teléfono si no tiene nombre (como Shopify). */
export function customerDisplayName(c: { firstName?: string | null; lastName?: string | null; email?: string | null; phone?: string | null }): string {
  return [c.firstName, c.lastName].filter(Boolean).join(' ') || c.email || c.phone || 'Cliente sin nombre';
}

// ---------- segmentos ----------

export * from './segment-query.js';

/** Quién creó el segmento: en Shopify (o venía de allí) o una persona en el ERP. */
export type SegmentCreator = { kind: 'SHOPIFY' } | { kind: 'USER'; name: string | null };

/** Clientes que cumplen el segmento (null = el ERP no puede contarlos: usa filtros de pedidos, carritos...). */
export type SegmentStats = { count: number; total: number; percent: number } | null;

export type SegmentListItem = {
  id: number;
  name: string;
  /** Tienda del segmento (null = segmento solo del ERP, sobre todos los clientes que ves). */
  shop: { id: number; name: string } | null;
  stats: SegmentStats;
  /** Fecha de la última creación o edición. */
  lastActivityAt: string;
  lastActivity: 'CREATED' | 'EDITED';
  createdBy: SegmentCreator;
};

export type SegmentResponse = SegmentListItem & {
  query: string;
  version: number;
  /** Filtros que el ERP no puede contar (los cuenta Shopify). */
  unsupported: string[];
  shopify: CustomerShopifySync | null;
};

export const SEGMENT_NAME_MAX = 255;

export const segmentInputSchema = z.object({
  name: z.string().trim().min(1, 'Escribe un nombre').max(SEGMENT_NAME_MAX, `Máximo ${SEGMENT_NAME_MAX} caracteres`),
  query: z.string().trim().min(1, 'Escribe una condición').max(5000),
});
export type SegmentInput = z.infer<typeof segmentInputSchema>;

export const segmentCreateSchema = segmentInputSchema.extend({
  /** Tienda donde se crea (y se envía); null = solo en el ERP. */
  shopId: z.number().int().positive().nullable(),
});
export type SegmentCreateInput = z.infer<typeof segmentCreateSchema>;

export const segmentUpdateSchema = segmentInputSchema.extend({ version: z.number().int().positive() });
export type SegmentUpdateInput = z.infer<typeof segmentUpdateSchema>;

export const SEGMENT_SORTS = ['name', '-name', 'activity', '-activity'] as const;

export const segmentsQuerySchema = paginationQuerySchema.extend({
  shop: z
    .string()
    .trim()
    .max(100)
    .regex(/^[a-z0-9-]+$/)
    .optional()
    .catch(undefined),
  sort: z.enum(SEGMENT_SORTS).default('-activity').catch('-activity'),
});
export type SegmentsQuery = z.output<typeof segmentsQuerySchema>;

/** Probar una condición (sin guardar): cuántos clientes la cumplen y una página de ellos. */
export const segmentPreviewSchema = z.object({
  query: z.string().trim().min(1, 'Escribe una condición').max(5000),
  shopId: z.number().int().positive().nullable(),
  page: z.number().int().min(1).max(10_000).default(1),
  pageSize: z.number().int().min(1).max(100).default(50),
});
export type SegmentPreviewInput = z.input<typeof segmentPreviewSchema>;

export type SegmentPreviewResponse = {
  stats: SegmentStats;
  /** Por qué no se puede contar en el ERP (filtros solo de Shopify) o error de la consulta. */
  message: string | null;
  items: CustomerListItem[];
  page: number;
  pageSize: number;
};

export const segmentBulkDeleteSchema = z.object({ ids: z.array(z.number().int().positive()).min(1).max(250) });
export * from './companies.js';
