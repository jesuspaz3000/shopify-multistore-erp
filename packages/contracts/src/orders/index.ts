import { z } from 'zod';
import { paginationQuerySchema } from '../common/index.js';

// Pedidos (Shopify > Pedidos). Viven solo en Shopify: el ERP los lee y guarda los cambios directamente allí.

/** Id del ERP para un pedido: "{tienda}-{número de Shopify}" (el id largo del pedido, no "#1001"). */
export const ORDER_ID_PATTERN = /^(\d+)-(\d+)$/;

export type OrderShopRef = { id: number; name: string };
export type OrderMoney = { amount: number; currency: string };

// ---------- Estados (con los nombres de Shopify en español) ----------

export const ORDER_FINANCIAL_STATUS_LABELS: Record<string, string> = {
  PENDING: 'Pago pendiente',
  AUTHORIZED: 'Autorizado',
  PARTIALLY_PAID: 'Pagado parcialmente',
  PAID: 'Pagado',
  PARTIALLY_REFUNDED: 'Reembolsado parcialmente',
  REFUNDED: 'Reembolsado',
  VOIDED: 'Anulado',
  EXPIRED: 'Vencido',
};

export const ORDER_FULFILLMENT_STATUS_LABELS: Record<string, string> = {
  UNFULFILLED: 'No preparado',
  PARTIALLY_FULFILLED: 'Preparado parcialmente',
  FULFILLED: 'Preparado',
  RESTOCKED: 'Reabastecido',
  PENDING_FULFILLMENT: 'Preparación pendiente',
  OPEN: 'Abierto',
  IN_PROGRESS: 'En curso',
  ON_HOLD: 'En espera',
  SCHEDULED: 'Programado',
  REQUEST_DECLINED: 'Solicitud rechazada',
  FULFILLMENT_NOT_REQUIRED: 'No requiere preparación',
};

/** Estado de la entrega (de la última preparación). */
export const ORDER_DELIVERY_STATUS_LABELS: Record<string, string> = {
  ATTEMPTED_DELIVERY: 'Intento de entrega',
  CANCELED: 'Cancelado',
  CONFIRMED: 'Confirmado',
  DELAYED: 'Retrasado',
  DELIVERED: 'Entregado',
  FAILURE: 'Fallido',
  FULFILLED: 'Preparado',
  CARRIER_PICKED_UP: 'Recogido por la transportista',
  IN_TRANSIT: 'En tránsito',
  LABEL_PRINTED: 'Etiqueta impresa',
  LABEL_PURCHASED: 'Etiqueta comprada',
  LABEL_VOIDED: 'Etiqueta anulada',
  MARKED_AS_FULFILLED: 'Marcado como preparado',
  NOT_DELIVERED: 'No entregado',
  OUT_FOR_DELIVERY: 'En reparto',
  READY_FOR_PICKUP: 'Listo para retiro',
  PICKED_UP: 'Retirado',
  SUBMITTED: 'Enviado a la transportista',
};

export const ORDER_DELIVERY_METHOD_LABELS: Record<string, string> = {
  SHIPPING: 'Envío',
  PICK_UP: 'Retiro en tienda',
  NONE: 'Sin entrega',
  RETAIL: 'Venta en tienda',
  LOCAL: 'Entrega local',
  PICKUP_POINT: 'Punto de retiro',
};

export const ORDER_RETURN_STATUS_LABELS: Record<string, string> = {
  IN_PROGRESS: 'Devolución en curso',
  INSPECTION_COMPLETE: 'Inspección completada',
  RETURNED: 'Devuelto',
  RETURN_FAILED: 'Devolución fallida',
  RETURN_REQUESTED: 'Devolución solicitada',
};

export const ORDER_CANCEL_REASONS = ['CUSTOMER', 'DECLINED', 'FRAUD', 'INVENTORY', 'STAFF', 'OTHER'] as const;
export type OrderCancelReason = (typeof ORDER_CANCEL_REASONS)[number];
export const ORDER_CANCEL_REASON_LABELS: Record<OrderCancelReason, string> = {
  CUSTOMER: 'El cliente cambió o canceló el pedido',
  DECLINED: 'Pago rechazado',
  FRAUD: 'Pedido fraudulento',
  INVENTORY: 'No hay suficiente inventario',
  STAFF: 'Error del personal',
  OTHER: 'Otro',
};

// ---------- Listado ----------

/** Pestañas de Shopify: Todos, No preparados, No pagados, Abiertos y Archivados. */
export const ORDER_TABS = ['all', 'unfulfilled', 'unpaid', 'open', 'archived'] as const;
export type OrderTab = (typeof ORDER_TABS)[number];
export const ORDER_TAB_LABELS: Record<OrderTab, string> = {
  all: 'Todos',
  unfulfilled: 'No preparados',
  unpaid: 'No pagados',
  open: 'Abiertos',
  archived: 'Archivados',
};

export const ordersQuerySchema = paginationQuerySchema.extend({
  shop: z
    .string()
    .trim()
    .max(100)
    .regex(/^[a-z0-9-]+$/)
    .optional()
    .catch(undefined),
  tab: z.enum(ORDER_TABS).default('all').catch('all'),
});
export type OrdersQuery = z.output<typeof ordersQuerySchema>;

export type OrderListItem = {
  id: string;
  shop: OrderShopRef;
  /** "#1001" */
  name: string;
  createdAt: string;
  customer: string | null;
  /** Canal de venta ("Tienda online", "Pedidos preliminares"...). */
  channel: string | null;
  total: OrderMoney;
  financialStatus: string | null;
  fulfillmentStatus: string;
  returnStatus: string;
  /** De la última preparación; null si aún no se preparó. */
  deliveryStatus: string | null;
  deliveryMethod: string | null;
  /** Fecha límite de preparación (la más próxima de lo pendiente). */
  fulfillBy: string | null;
  itemsCount: number;
  tags: string[];
  cancelled: boolean;
  closed: boolean;
  test: boolean;
};

export type OrdersPage = {
  items: OrderListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  /** Tiendas sin permiso de pedidos o con un error de Shopify. */
  missingScope: OrderShopRef[];
  failed: (OrderShopRef & { message: string })[];
};

// ---------- Indicadores de hoy (franja superior de la lista) ----------

export const ORDER_METRIC_KEYS = ['orders', 'items', 'reversals', 'fulfilled', 'delivered', 'fulfillTime'] as const;
export type OrderMetricKey = (typeof ORDER_METRIC_KEYS)[number];
export const ORDER_METRIC_LABELS: Record<OrderMetricKey, string> = {
  orders: 'Pedidos',
  items: 'Artículos pedidos',
  reversals: 'Reversiones de ventas',
  fulfilled: 'Pedidos preparados',
  delivered: 'Pedidos entregados',
  fulfillTime: 'Tiempo desde el pedido hasta la preparación',
};

export type OrderMetric = {
  key: OrderMetricKey;
  /** null = sin datos (se muestra "—"). fulfillTime va en segundos. */
  value: number | null;
  /** Solo en importes (reversiones de ventas). */
  currency: string | null;
  /** Valor por hora de hoy (para la línea pequeña). */
  points: number[];
};

export type OrderMetrics = { metrics: OrderMetric[]; missingScope: OrderShopRef[]; failed: (OrderShopRef & { message: string })[] };

// ---------- Detalle ----------

export type OrderLineItem = {
  id: string;
  title: string;
  variantTitle: string | null;
  sku: string | null;
  quantity: number;
  /** Lo que falta preparar. */
  unfulfilledQuantity: number;
  unitPrice: number;
  /** Precio antes de descuentos (si cambió). */
  originalUnitPrice: number;
  total: number;
  image: string | null;
  /** Id del producto en Shopify (número); null en artículos personalizados. */
  productId: string | null;
};

export type OrderFulfillmentOrder = {
  id: string;
  status: string;
  location: string | null;
  deliveryMethod: string | null;
  fulfillBy: string | null;
  /** Se puede marcar como preparado desde el ERP. */
  canFulfill: boolean;
  lineItems: { lineItemId: string; remaining: number; total: number }[];
};

export type OrderFulfillment = {
  id: string;
  /** "#1001-F1" */
  name: string;
  status: string;
  displayStatus: string | null;
  createdAt: string;
  location: string | null;
  tracking: { company: string | null; number: string | null; url: string | null }[];
  lineItems: { lineItemId: string; quantity: number }[];
};

export type OrderEvent = { id: string; at: string; text: string };

export type OrderDetail = {
  id: string;
  shop: OrderShopRef & { currency: string; timezone: string | null };
  name: string;
  /** Enlace al pedido en el admin de Shopify. */
  adminUrl: string | null;
  createdAt: string;
  channel: string | null;
  financialStatus: string | null;
  fulfillmentStatus: string;
  returnStatus: string;
  cancelledAt: string | null;
  cancelReason: string | null;
  closed: boolean;
  test: boolean;
  customer: {
    name: string;
    email: string | null;
    phone: string | null;
    ordersCount: number;
    /** Ficha del cliente en el ERP, si ya se trajo de Shopify. */
    erpId: number | null;
  } | null;
  email: string | null;
  phone: string | null;
  note: string | null;
  tags: string[];
  /** Líneas de la dirección como las muestra Shopify. */
  shippingAddress: string[] | null;
  billingAddress: string[] | null;
  lineItems: OrderLineItem[];
  fulfillmentOrders: OrderFulfillmentOrder[];
  fulfillments: OrderFulfillment[];
  payment: {
    currency: string;
    itemsCount: number;
    subtotal: number;
    discounts: number;
    discountCodes: string[];
    shipping: number;
    shippingTitle: string | null;
    taxes: number;
    total: number;
    paid: number;
    refunded: number;
    outstanding: number;
    gateways: string[];
  };
  canMarkAsPaid: boolean;
  /** Recomendación de Shopify sobre fraude: NONE (sin riesgo), ACCEPT, INVESTIGATE, CANCEL; null = no disponible. */
  risk: string | null;
  events: OrderEvent[];
  /** Pedidos anterior (más nuevo) y siguiente (más antiguo) de la misma tienda, para las flechas. */
  newer: string | null;
  older: string | null;
};

// ---------- Cambios en un pedido ----------

const tagSchema = z.string().trim().min(1).max(40);

export const orderUpdateSchema = z
  .object({
    note: z.string().max(5000).nullable(),
    tags: z.array(tagSchema).max(250),
    email: z.email().max(255).nullable(),
  })
  .partial();
export type OrderUpdateInput = z.infer<typeof orderUpdateSchema>;

export const orderFulfillSchema = z.object({
  fulfillmentOrderId: z.string().regex(/^gid:\/\/shopify\/FulfillmentOrder\/\d+$/),
  notifyCustomer: z.boolean().default(false),
  tracking: z
    .object({
      company: z.string().trim().max(100).optional(),
      number: z.string().trim().max(100).optional(),
      url: z.url({ protocol: /^https?$/ }).max(500).optional(),
    })
    .nullable()
    .default(null),
});
export type OrderFulfillInput = z.input<typeof orderFulfillSchema>;

export const orderArchiveSchema = z.object({ archived: z.boolean() });

export const orderCancelSchema = z.object({
  reason: z.enum(ORDER_CANCEL_REASONS),
  /** Devolver lo pagado al método de pago original. */
  refund: z.boolean().default(true),
  restock: z.boolean().default(true),
  notifyCustomer: z.boolean().default(true),
  staffNote: z.string().trim().max(255).optional(),
});
export type OrderCancelInput = z.input<typeof orderCancelSchema>;

// ---------- Crear pedido (borrador de Shopify que se completa) ----------

export const ORDER_LOOKUP_KINDS = ['products', 'customers'] as const;
export type OrderLookupKind = (typeof ORDER_LOOKUP_KINDS)[number];

export const orderLookupQuerySchema = z.object({
  shopId: z.coerce.number().int().positive(),
  kind: z.enum(ORDER_LOOKUP_KINDS),
  q: z.string().trim().max(100).default(''),
});
export type OrderLookupQuery = z.output<typeof orderLookupQuerySchema>;

export type OrderLookupVariant = {
  id: string;
  title: string;
  sku: string | null;
  price: number;
  /** null = Shopify no lleva el inventario de esta variante. */
  available: number | null;
  image: string | null;
};
export type OrderLookupProduct = { id: string; title: string; image: string | null; variants: OrderLookupVariant[] };
export type OrderLookupCustomer = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  ordersCount: number;
  /** Dirección predeterminada (se usa para el envío). */
  address: string[] | null;
};
export type OrderLookupResult = {
  products: OrderLookupProduct[];
  customers: OrderLookupCustomer[];
  /** Moneda de la tienda y las monedas en las que se puede crear el pedido. */
  currency: string;
  currencies: string[];
};

const variantIdSchema = z.string().regex(/^gid:\/\/shopify\/ProductVariant\/\d+$/);
const money = z.number().min(0).max(1_000_000_000);

const discountSchema = z
  .object({
    type: z.enum(['PERCENTAGE', 'FIXED_AMOUNT']),
    value: z.number().positive().max(1_000_000_000),
    reason: z.string().trim().max(255).default(''),
  })
  .refine((d) => d.type !== 'PERCENTAGE' || d.value <= 100, { message: 'El porcentaje no puede ser mayor que 100', path: ['value'] });

export const orderDraftLineSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('variant'),
    variantId: variantIdSchema,
    quantity: z.number().int().min(1).max(100_000),
    /** Precio cambiado a mano en Shopify (se conserva al guardar un borrador). */
    priceOverride: money.nullable().default(null),
    /** Descuento de la línea puesto en Shopify (se conserva al guardar un borrador). */
    discount: discountSchema.nullable().default(null),
  }),
  z.object({
    kind: z.literal('custom'),
    title: z.string().trim().min(1, 'Escribe el nombre del artículo').max(255),
    price: money,
    quantity: z.number().int().min(1).max(100_000),
    taxable: z.boolean().default(true),
    requiresShipping: z.boolean().default(true),
    weight: z.object({ value: z.number().min(0).max(1_000_000), unit: z.enum(['KILOGRAMS', 'GRAMS', 'POUNDS', 'OUNCES']) }).nullable().default(null),
    discount: discountSchema.nullable().default(null),
  }),
]);
export type OrderDraftLine = z.input<typeof orderDraftLineSchema>;

export const orderDraftSchema = z.object({
  lineItems: z.array(orderDraftLineSchema).max(250),
  customerId: z
    .string()
    .regex(/^gid:\/\/shopify\/Customer\/\d+$/)
    .nullable()
    .default(null),
  note: z.string().max(5000).default(''),
  tags: z.array(tagSchema).max(250).default([]),
  discount: discountSchema.nullable().default(null),
  shipping: z
    .object({ title: z.string().trim().min(1, 'Escribe el nombre de la tarifa').max(255), price: money })
    .nullable()
    .default(null),
  /** Moneda del pedido (una de las monedas activas de la tienda); null = la de la tienda. */
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .nullable()
    .default(null),
});
export type OrderDraftInput = z.input<typeof orderDraftSchema>;

export const orderCalculateSchema = z.object({ shopId: z.number().int().positive(), draft: orderDraftSchema });
export type OrderCalculateInput = z.input<typeof orderCalculateSchema>;

export type OrderCalculation = {
  currency: string;
  lineItems: { title: string; variantTitle: string | null; sku: string | null; quantity: number; unitPrice: number; total: number; image: string | null; custom: boolean }[];
  itemsCount: number;
  subtotal: number;
  discount: number;
  shipping: number;
  taxes: number;
  taxesIncluded: boolean;
  total: number;
  /** Avisos de Shopify (sin inventario, etc.). */
  warnings: string[];
};

/** Condiciones de pago cuando el pedido queda con el pago pendiente. */
export const ORDER_PAYMENT_TERMS = ['RECEIPT', 'FULFILLMENT', 'NET_7', 'NET_15', 'NET_30', 'NET_45', 'NET_60', 'NET_90'] as const;
export type OrderPaymentTerms = (typeof ORDER_PAYMENT_TERMS)[number];
export const ORDER_PAYMENT_TERMS_LABELS: Record<OrderPaymentTerms, string> = {
  RECEIPT: 'Al recibir la factura',
  FULFILLMENT: 'Al preparar el pedido',
  NET_7: 'En 7 días',
  NET_15: 'En 15 días',
  NET_30: 'En 30 días',
  NET_45: 'En 45 días',
  NET_60: 'En 60 días',
  NET_90: 'En 90 días',
};

export const orderCreateSchema = orderCalculateSchema.extend({
  payment: z.discriminatedUnion('kind', [z.object({ kind: z.literal('paid') }), z.object({ kind: z.literal('pending'), terms: z.enum(ORDER_PAYMENT_TERMS) })]),
});
export type OrderCreateInput = z.input<typeof orderCreateSchema>;
export type OrderCreateResult = { id: string; name: string };

// ---------- Borradores (pedidos preliminares de Shopify) ----------

/** Id del ERP para un borrador: "{tienda}-{número de Shopify}", como los pedidos. */
export const DRAFT_ORDER_STATUSES = ['OPEN', 'INVOICE_SENT', 'COMPLETED'] as const;
export type DraftOrderStatus = (typeof DRAFT_ORDER_STATUSES)[number];
export const DRAFT_ORDER_STATUS_LABELS: Record<string, string> = {
  OPEN: 'Abierto',
  INVOICE_SENT: 'Factura enviada',
  COMPLETED: 'Completado',
};

export const DRAFT_ORDER_TABS = ['all', 'open', 'invoice_sent', 'completed'] as const;
export type DraftOrderTab = (typeof DRAFT_ORDER_TABS)[number];
export const DRAFT_ORDER_TAB_LABELS: Record<DraftOrderTab, string> = {
  all: 'Todos',
  open: 'Abiertos',
  invoice_sent: 'Factura enviada',
  completed: 'Completados',
};

export const draftOrdersQuerySchema = ordersQuerySchema.extend({ tab: z.enum(DRAFT_ORDER_TABS).default('all').catch('all') });
export type DraftOrdersQuery = z.output<typeof draftOrdersQuerySchema>;

export type DraftOrderListItem = {
  id: string;
  shop: OrderShopRef;
  /** "#D10" */
  name: string;
  poNumber: string | null;
  /** Última modificación (la "Fecha" de Shopify). */
  updatedAt: string;
  customer: string | null;
  /** Empresa (pedidos B2B). */
  company: string | null;
  status: string;
  total: OrderMoney;
  /** Pedido creado al completarlo (id del ERP). */
  orderId: string | null;
};

export type DraftOrdersPage = Omit<OrdersPage, 'items'> & { items: DraftOrderListItem[] };

/** Línea del borrador con lo que muestra el editor. */
export type DraftOrderDetailLine =
  | {
      kind: 'variant';
      variantId: string;
      productTitle: string;
      variantTitle: string | null;
      sku: string | null;
      price: number;
      available: number | null;
      image: string | null;
      quantity: number;
      priceOverride: number | null;
      discount: { type: 'PERCENTAGE' | 'FIXED_AMOUNT'; value: number; reason: string } | null;
    }
  | {
      kind: 'custom';
      title: string;
      price: number;
      quantity: number;
      taxable: boolean;
      requiresShipping: boolean;
      weight: { value: number; unit: 'KILOGRAMS' | 'GRAMS' | 'POUNDS' | 'OUNCES' } | null;
      discount: { type: 'PERCENTAGE' | 'FIXED_AMOUNT'; value: number; reason: string } | null;
    };

export type DraftOrderDetail = {
  id: string;
  shop: OrderShopRef & { currency: string };
  name: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  invoiceSentAt: string | null;
  /** Pedido creado al completarlo. */
  order: { id: string; name: string } | null;
  adminUrl: string | null;
  company: string | null;
  customer: OrderLookupCustomer | null;
  lines: DraftOrderDetailLine[];
  note: string;
  tags: string[];
  discount: { type: 'PERCENTAGE' | 'FIXED_AMOUNT'; value: number; reason: string } | null;
  shipping: { title: string; price: number } | null;
  /** Moneda del borrador (null = la de la tienda). */
  currency: string | null;
};

/** Guardar como borrador (sin crear el pedido). */
export const draftOrderSaveSchema = orderCalculateSchema;
export type DraftOrderSaveInput = OrderCalculateInput;
export const draftOrderUpdateSchema = z.object({ draft: orderDraftSchema });
export type DraftOrderUpdateInput = z.input<typeof draftOrderUpdateSchema>;
/** Crear el pedido desde el borrador: guarda lo editado y lo completa. */
export const draftOrderCompleteSchema = draftOrderUpdateSchema.extend({ payment: orderCreateSchema.shape.payment });
export type DraftOrderCompleteInput = z.input<typeof draftOrderCompleteSchema>;
export type DraftOrderSaveResult = { id: string; name: string };
