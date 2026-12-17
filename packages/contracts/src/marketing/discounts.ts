// Descuentos (Shopify > Descuentos): se leen y se guardan directamente en Shopify, no se copian en la base del ERP.
import { z } from 'zod';
import { paginationQuerySchema } from '../common/index.js';

// ---------- Tipos, métodos y estados ----------

/** Los 4 tipos que se crean desde el admin de Shopify. APP = descuento de una app (solo lectura en el ERP). */
export const DISCOUNT_TYPES = ['PRODUCT', 'BXGY', 'ORDER', 'SHIPPING'] as const;
export type DiscountType = (typeof DISCOUNT_TYPES)[number] | 'APP';

export const DISCOUNT_TYPE_LABELS: Record<DiscountType, { label: string; help: string }> = {
  PRODUCT: { label: 'Monto de descuento en productos', help: 'Aplicar descuento a productos o colecciones de productos específicos' },
  BXGY: { label: 'Compra X y obtén Y', help: 'Aplicar descuento a productos o colecciones de productos específicos' },
  ORDER: { label: 'Monto de descuento en el pedido', help: 'Aplicar descuento al monto total del pedido' },
  SHIPPING: { label: 'Envío gratis', help: 'Ofrecer envío gratis en un pedido' },
  APP: { label: 'Descuento de una app', help: 'Creado por una app instalada en la tienda' },
};

export const DISCOUNT_METHODS = ['CODE', 'AUTOMATIC'] as const;
export type DiscountMethod = (typeof DISCOUNT_METHODS)[number];
export const DISCOUNT_METHOD_LABELS: Record<DiscountMethod, string> = { CODE: 'Código', AUTOMATIC: 'Automático' };

export const DISCOUNT_STATUSES = ['ACTIVE', 'SCHEDULED', 'EXPIRED'] as const;
export type DiscountStatus = (typeof DISCOUNT_STATUSES)[number];
export const DISCOUNT_STATUS_LABELS: Record<DiscountStatus, string> = { ACTIVE: 'Activo', SCHEDULED: 'Programado', EXPIRED: 'Caducado' };

export const DISCOUNT_PURCHASE_TYPES = ['ONE_TIME', 'SUBSCRIPTION', 'BOTH'] as const;
export type DiscountPurchaseType = (typeof DISCOUNT_PURCHASE_TYPES)[number];
export const DISCOUNT_PURCHASE_TYPE_LABELS: Record<DiscountPurchaseType, string> = {
  ONE_TIME: 'Compra única',
  SUBSCRIPTION: 'Suscripción',
  BOTH: 'Ambos',
};

// ---------- Lo que se elige (ids de Shopify) ----------

const gid = (type: string) => z.string().regex(new RegExp(`^gid://shopify/${type}/\\d+$`), `Id de ${type} no válido`);
const image = z.string().max(2000).nullable().optional();

/** Producto completo (variantIds null) o solo algunas de sus variantes. */
export const discountProductSchema = z.object({
  id: gid('Product'),
  title: z.string().optional(),
  image,
  totalVariants: z.number().int().min(0).optional(),
  variantIds: z.array(gid('ProductVariant')).min(1).max(250).nullable(),
});
export type DiscountProduct = z.infer<typeof discountProductSchema>;

export const discountCollectionSchema = z.object({
  id: gid('Collection'),
  title: z.string().optional(),
  image,
  productsCount: z.number().int().min(0).optional(),
});
export type DiscountCollection = z.infer<typeof discountCollectionSchema>;

export const discountCustomerSchema = z.object({ id: gid('Customer'), title: z.string().optional(), subtitle: z.string().nullable().optional() });
export type DiscountCustomer = z.infer<typeof discountCustomerSchema>;

export const discountSegmentSchema = z.object({ id: gid('Segment'), title: z.string().optional() });
export type DiscountSegment = z.infer<typeof discountSegmentSchema>;

/** A qué artículos se aplica. ALL solo en los descuentos del pedido. */
export const discountItemsSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('ALL') }),
  z.object({ kind: z.literal('PRODUCTS'), products: z.array(discountProductSchema).min(1, 'Elige al menos un producto').max(100) }),
  z.object({ kind: z.literal('COLLECTIONS'), collections: z.array(discountCollectionSchema).min(1, 'Elige al menos una colección').max(100) }),
]);
export type DiscountItems = z.infer<typeof discountItemsSchema>;

/** Quién puede usarlo ("Elegibilidad"). OTHER = mercados u otra condición que el ERP no edita (se conserva). */
export const discountEligibilitySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('ALL') }),
  z.object({ kind: z.literal('SEGMENTS'), segments: z.array(discountSegmentSchema).min(1, 'Elige al menos un segmento').max(100) }),
  z.object({ kind: z.literal('CUSTOMERS'), customers: z.array(discountCustomerSchema).min(1, 'Elige al menos un cliente').max(100) }),
  z.object({ kind: z.literal('OTHER') }),
]);
export type DiscountEligibility = z.infer<typeof discountEligibilitySchema>;
export type DiscountEligibilityKind = DiscountEligibility['kind'];

const money = z.number({ error: 'Escribe un monto' }).positive('Debe ser mayor que 0').max(1_000_000_000);
const quantity = z.number({ error: 'Escribe una cantidad' }).int('Debe ser un número entero').min(1, 'Debe ser al menos 1').max(1_000_000);

export const discountMinimumSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('NONE') }),
  z.object({ kind: z.literal('SUBTOTAL'), amount: money }),
  z.object({ kind: z.literal('QUANTITY'), quantity }),
]);
export type DiscountMinimum = z.infer<typeof discountMinimumSchema>;

const percentage = z.number({ error: 'Escribe un porcentaje' }).gt(0, 'Debe ser mayor que 0').max(100, 'Máximo 100 %');

/** Valor de un descuento en productos o en el pedido. oncePerOrder: el monto fijo se aplica una vez y no por artículo. */
export const discountValueSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('PERCENTAGE'), percentage }),
  z.object({ kind: z.literal('AMOUNT'), amount: money, oncePerOrder: z.boolean().default(false) }),
]);
export type DiscountValue = z.infer<typeof discountValueSchema>;

/** Lo que obtiene el cliente en "Compra X y obtén Y". */
export const discountGetsValueSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('PERCENTAGE'), percentage }),
  z.object({ kind: z.literal('AMOUNT'), amount: money }),
  z.object({ kind: z.literal('FREE') }),
]);
export type DiscountGetsValue = z.infer<typeof discountGetsValueSchema>;

const productItems = discountItemsSchema.refine((i): boolean => i.kind !== 'ALL', 'Elige productos o colecciones');
const purchaseType = z.enum(DISCOUNT_PURCHASE_TYPES).default('ONE_TIME');

export const discountDetailsSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('PRODUCT'), value: discountValueSchema, items: productItems, purchaseType, minimum: discountMinimumSchema }),
  z.object({ type: z.literal('ORDER'), value: discountValueSchema, minimum: discountMinimumSchema }),
  z.object({
    type: z.literal('BXGY'),
    buys: z.discriminatedUnion('kind', [z.object({ kind: z.literal('QUANTITY'), quantity }), z.object({ kind: z.literal('AMOUNT'), amount: money })]),
    buysItems: productItems,
    purchaseType,
    getsQuantity: quantity,
    getsItems: productItems,
    getsValue: discountGetsValueSchema,
    usesPerOrderLimit: quantity.nullable(),
  }),
  z.object({
    type: z.literal('SHIPPING'),
    /** null = todos los países. */
    countries: z
      .array(z.string().regex(/^[A-Z]{2}$/))
      .min(1, 'Elige al menos un país')
      .max(250)
      .nullable(),
    maxShippingPrice: money.nullable(),
    purchaseType,
    minimum: discountMinimumSchema,
  }),
]);
export type DiscountDetails = z.infer<typeof discountDetailsSchema>;

export const discountCombinesSchema = z.object({ product: z.boolean(), order: z.boolean(), shipping: z.boolean() });
export type DiscountCombines = z.infer<typeof discountCombinesSchema>;

const isoDate = z.iso.datetime({ offset: true, error: 'Fecha no válida' });

/** Lo que se edita en el formulario (igual al crear y al guardar). */
export const discountInputSchema = z
  .object({
    method: z.enum(DISCOUNT_METHODS),
    /** Código que escribe el cliente (método CODE). En los automáticos, el título. */
    code: z.string().trim().max(255).default(''),
    title: z.string().trim().max(255).default(''),
    details: discountDetailsSchema,
    eligibility: discountEligibilitySchema,
    combinesWith: discountCombinesSchema,
    /** Solo con código. */
    usageLimit: quantity.nullable().default(null),
    oncePerCustomer: z.boolean().default(false),
    startsAt: isoDate,
    endsAt: isoDate.nullable(),
    tags: z.array(z.string().trim().min(1).max(255)).max(250).default([]),
  })
  // `when`: se revisan aunque otros campos tengan errores (así el formulario marca todo a la vez).
  .refine((d) => d.method !== 'CODE' || !!d.code?.trim(), { path: ['code'], message: 'Escribe el código de descuento', when: () => true })
  .refine((d) => d.method !== 'CODE' || !/\s/.test(d.code?.trim() ?? ''), { path: ['code'], message: 'El código no puede tener espacios', when: () => true })
  .refine((d) => d.method !== 'AUTOMATIC' || !!d.title?.trim(), { path: ['title'], message: 'Escribe el título', when: () => true })
  .refine((d) => !d.endsAt || !d.startsAt || !(Date.parse(d.endsAt) <= Date.parse(d.startsAt)), {
    path: ['endsAt'],
    message: 'La fecha de finalización debe ser posterior a la de inicio',
    when: () => true,
  });
export type DiscountInput = z.input<typeof discountInputSchema>;
export type DiscountInputOutput = z.output<typeof discountInputSchema>;

export const discountCreateSchema = z.object({ shopId: z.number().int().positive(), discount: discountInputSchema });
export type DiscountCreateInput = z.input<typeof discountCreateSchema>;

export const discountUpdateSchema = z.object({ discount: discountInputSchema });
export type DiscountUpdateInput = z.input<typeof discountUpdateSchema>;

/** Id del ERP para un descuento: "{tienda}-{c|a}{número de Shopify}" (c = con código, a = automático). */
export const DISCOUNT_ID_PATTERN = /^(\d+)-([ca])(\d+)$/;

export const discountBulkSchema = z.object({
  action: z.enum(['ACTIVATE', 'DEACTIVATE', 'DELETE']),
  ids: z.array(z.string().regex(DISCOUNT_ID_PATTERN)).min(1).max(100),
});
export type DiscountBulkInput = z.infer<typeof discountBulkSchema>;
export type DiscountBulkResult = { affected: number; failed: { id: string; message: string }[] };

// ---------- Listado ----------

export const DISCOUNT_STATUS_FILTERS = ['all', 'active', 'scheduled', 'expired'] as const;
export type DiscountStatusFilter = (typeof DISCOUNT_STATUS_FILTERS)[number];

export const discountsQuerySchema = paginationQuerySchema.extend({
  shop: z
    .string()
    .trim()
    .max(100)
    .regex(/^[a-z0-9-]+$/)
    .optional()
    .catch(undefined),
  status: z.enum(DISCOUNT_STATUS_FILTERS).default('all').catch('all'),
});
export type DiscountsQuery = z.output<typeof discountsQuerySchema>;

export type DiscountShopRef = { id: number; name: string };

export type DiscountListItem = {
  id: string;
  shop: DiscountShopRef;
  method: DiscountMethod;
  type: DiscountType;
  status: DiscountStatus;
  /** Código (o el título en los automáticos). */
  title: string;
  /** Resumen de Shopify ("Compra 1 artículo y obtén 1 artículo con 10 % de descuento"). */
  summary: string;
  eligibility: DiscountEligibilityKind;
  combinesWith: DiscountCombines;
  usageCount: number;
  createdAt: string;
};

export type DiscountsPage = {
  items: DiscountListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  /** Tiendas que no se pudieron leer: sin permiso de descuentos o con un error de Shopify. */
  missingScope: DiscountShopRef[];
  failed: (DiscountShopRef & { message: string })[];
};

// ---------- Detalle ----------

export type DiscountResponse = {
  id: string;
  shop: DiscountShopRef & { currency: string; timezone: string | null };
  type: DiscountType;
  status: DiscountStatus;
  summary: string;
  usageCount: number;
  totalSales: { amount: number; currency: string } | null;
  /** Cuántos códigos tiene (los de Shopify pueden tener varios; el ERP edita el primero). */
  codesCount: number;
  createdAt: string;
  updatedAt: string;
  /** Los descuentos de apps (Functions) solo se ven. */
  editable: boolean;
  discount: DiscountInputOutput;
};

// ---------- Buscadores (productos, colecciones, clientes y segmentos de la tienda) ----------

export const DISCOUNT_LOOKUP_KINDS = ['products', 'collections', 'customers', 'segments'] as const;
export type DiscountLookupKind = (typeof DISCOUNT_LOOKUP_KINDS)[number];

export const discountLookupQuerySchema = z.object({
  shopId: z.coerce.number().int().positive(),
  kind: z.enum(DISCOUNT_LOOKUP_KINDS),
  q: z.string().trim().max(100).default(''),
});
export type DiscountLookupQuery = z.output<typeof discountLookupQuerySchema>;

export type DiscountLookupItem = {
  id: string;
  title: string;
  subtitle: string | null;
  image: string | null;
  /** Productos con varias variantes: se puede elegir solo algunas. */
  variants?: { id: string; title: string }[];
  totalVariants?: number;
  productsCount?: number;
};
