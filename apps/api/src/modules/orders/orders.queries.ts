import type {
  OrderCalculation,
  OrderDetail,
  OrderEvent,
  OrderListItem,
  OrderLookupCustomer,
  OrderLookupProduct,
  OrderPaymentTerms,
  OrderShopRef,
  OrderTab,
  orderDraftSchema,
} from '@erp/contracts';
import type { z } from 'zod';

// Consultas a la Admin API de Shopify (2026-10) y su traducción a los contratos del ERP. Funciones puras: se prueban solas.

// ---------- tipos de Shopify (solo lo que se pide) ----------

type Money = { shopMoney: { amount: string; currencyCode?: string } };
type PMoney = { presentmentMoney: { amount: string } };

export type ShopifyOrderListNode = {
  id: string;
  name: string;
  createdAt: string;
  closed: boolean;
  cancelledAt: string | null;
  test: boolean;
  displayFinancialStatus: string | null;
  displayFulfillmentStatus: string;
  returnStatus: string;
  tags: string[];
  currentSubtotalLineItemsQuantity: number;
  totalPriceSet: Money;
  customer: { displayName: string } | null;
  channelInformation: { channelDefinition: { channelName: string | null } | null } | null;
  app: { name: string } | null;
  fulfillments: { displayStatus: string | null; createdAt: string }[];
  fulfillmentOrders: { nodes: { status: string; fulfillBy: string | null; deliveryMethod: { methodType: string } | null }[] };
};

export type ShopifyOrderDetail = Omit<ShopifyOrderListNode, 'fulfillmentOrders' | 'fulfillments'> & {
  legacyResourceId: string;
  cancelReason: string | null;
  email: string | null;
  phone: string | null;
  note: string | null;
  canMarkAsPaid: boolean;
  discountCodes: string[];
  paymentGatewayNames: string[];
  customer: { id: string; displayName: string; email: string | null; phone: string | null; numberOfOrders: string } | null;
  shippingAddress: { formatted: string[] } | null;
  billingAddress: { formatted: string[] } | null;
  shippingLine: { title: string } | null;
  subtotalPriceSet: Money;
  totalDiscountsSet: Money;
  totalShippingPriceSet: Money;
  totalTaxSet: Money;
  totalReceivedSet: Money;
  totalRefundedSet: Money;
  totalOutstandingSet: Money;
  risk: { recommendation: string | null } | null;
  lineItems: {
    nodes: {
      id: string;
      title: string;
      variantTitle: string | null;
      sku: string | null;
      quantity: number;
      currentQuantity: number;
      unfulfilledQuantity: number;
      originalUnitPriceSet: Money;
      discountedUnitPriceAfterAllDiscountsSet: Money;
      discountedTotalSet: Money;
      image: { url: string } | null;
      product: { legacyResourceId: string } | null;
    }[];
  };
  fulfillmentOrders: {
    nodes: {
      id: string;
      status: string;
      fulfillBy: string | null;
      assignedLocation: { name: string | null } | null;
      deliveryMethod: { methodType: string } | null;
      supportedActions: { action: string }[];
      lineItems: { nodes: { remainingQuantity: number; totalQuantity: number; lineItem: { id: string } }[] };
    }[];
  };
  fulfillments: {
    id: string;
    name: string;
    status: string;
    displayStatus: string | null;
    createdAt: string;
    location: { name: string } | null;
    trackingInfo: { company: string | null; number: string | null; url: string | null }[];
    fulfillmentLineItems: { nodes: { quantity: number; lineItem: { id: string } }[] };
  }[];
  events: { nodes: { id: string; createdAt: string; message: string }[] };
};

// ---------- consultas ----------

/** Campos comunes a la lista y al detalle (el detalle pide más de las preparaciones). */
const LIST_FIELDS = `
  id name createdAt closed cancelledAt test displayFinancialStatus displayFulfillmentStatus returnStatus tags currentSubtotalLineItemsQuantity
  totalPriceSet { shopMoney { amount currencyCode } }
  customer { displayName }
  channelInformation { channelDefinition { channelName } }
  app { name }
`;

export const ORDERS_QUERY = `query OrdersList($first: Int!, $after: String, $query: String) {
  orders(first: $first, after: $after, query: $query, sortKey: CREATED_AT, reverse: true) {
    pageInfo { hasNextPage endCursor }
    nodes {
      ${LIST_FIELDS}
      fulfillments(first: 5) { displayStatus createdAt }
      fulfillmentOrders(first: 5) { nodes { status fulfillBy deliveryMethod { methodType } } }
    }
  }
  ordersCount(query: $query, limit: 10000) { count }
}`;

export const ORDER_QUERY = `query OrderDetail($id: ID!) {
  order(id: $id) {
    ${LIST_FIELDS}
    legacyResourceId cancelReason email phone note canMarkAsPaid discountCodes paymentGatewayNames
    customer { id displayName email phone numberOfOrders }
    shippingAddress { formatted(withName: true) }
    billingAddress { formatted(withName: true) }
    shippingLine { title }
    subtotalPriceSet { shopMoney { amount } } totalDiscountsSet { shopMoney { amount } } totalShippingPriceSet { shopMoney { amount } }
    totalTaxSet { shopMoney { amount } } totalReceivedSet { shopMoney { amount } } totalRefundedSet { shopMoney { amount } } totalOutstandingSet { shopMoney { amount } }
    risk { recommendation }
    lineItems(first: 250) { nodes {
      id title variantTitle sku quantity currentQuantity unfulfilledQuantity
      originalUnitPriceSet { shopMoney { amount } } discountedUnitPriceAfterAllDiscountsSet { shopMoney { amount } } discountedTotalSet { shopMoney { amount } }
      image { url(transform: { maxWidth: 160 }) } product { legacyResourceId }
    } }
    fulfillmentOrders(first: 20) { nodes {
      id status fulfillBy assignedLocation { name } deliveryMethod { methodType } supportedActions { action }
      lineItems(first: 250) { nodes { remainingQuantity totalQuantity lineItem { id } } }
    } }
    fulfillments(first: 20) {
      id name status displayStatus createdAt location { name } trackingInfo(first: 5) { company number url }
      fulfillmentLineItems(first: 250) { nodes { quantity lineItem { id } } }
    }
    events(first: 100, sortKey: CREATED_AT, reverse: true) { nodes { id createdAt message } }
  }
}`;

/** Pedido más nuevo y más antiguo que uno (flechas del detalle). */
export const ORDER_NEIGHBORS_QUERY = `query OrderNeighbors($newer: String!, $older: String!) {
  newer: orders(first: 1, sortKey: CREATED_AT, query: $newer) { nodes { legacyResourceId } }
  older: orders(first: 1, sortKey: CREATED_AT, reverse: true, query: $older) { nodes { legacyResourceId } }
}`;

/** Preparaciones de hoy (para el tiempo medio desde el pedido hasta la preparación). */
export const FULFILL_TIME_QUERY = `query OrdersFulfillTime($query: String!) {
  orders(first: 100, query: $query, sortKey: UPDATED_AT, reverse: true) { nodes { createdAt fulfillments(first: 10) { createdAt } } }
}`;

export const SHOPIFYQL_QUERY = `query OrdersShopifyql($query: String!) { shopifyqlQuery(query: $query) { tableData { rows } parseErrors } }`;

export const METRIC_QUERIES = {
  sales: 'FROM sales SHOW orders, quantity_ordered, sales_reversals TIMESERIES hour WITH TOTALS SINCE today UNTIL today',
  fulfillments: 'FROM fulfillments SHOW orders_fulfilled, orders_delivered TIMESERIES hour WITH TOTALS SINCE today UNTIL today',
} as const;

const USER_ERRORS = 'userErrors { field message }';

export const ORDER_UPDATE = `mutation OrderUpdate($input: OrderInput!) { result: orderUpdate(input: $input) { ${USER_ERRORS} } }`;
export const ORDER_MARK_PAID = `mutation OrderMarkAsPaid($input: OrderMarkAsPaidInput!) { result: orderMarkAsPaid(input: $input) { ${USER_ERRORS} } }`;
export const ORDER_CLOSE = `mutation OrderClose($input: OrderCloseInput!) { result: orderClose(input: $input) { ${USER_ERRORS} } }`;
export const ORDER_OPEN = `mutation OrderOpen($input: OrderOpenInput!) { result: orderOpen(input: $input) { ${USER_ERRORS} } }`;
export const ORDER_FULFILL = `mutation OrderFulfill($fulfillment: FulfillmentInput!) { result: fulfillmentCreate(fulfillment: $fulfillment) { ${USER_ERRORS} } }`;
export const ORDER_CANCEL = `mutation OrderCancel($orderId: ID!, $reason: OrderCancelReason!, $restock: Boolean!, $notifyCustomer: Boolean, $staffNote: String, $refundMethod: OrderCancelRefundMethodInput) {
  result: orderCancel(orderId: $orderId, reason: $reason, restock: $restock, notifyCustomer: $notifyCustomer, staffNote: $staffNote, refundMethod: $refundMethod) {
    job { id done } userErrors: orderCancelUserErrors { field message }
  }
}`;

const CALCULATED_FIELDS = `
  currencyCode presentmentCurrencyCode taxesIncluded totalQuantityOfLineItems
  lineItems { title variantTitle sku quantity custom image { url(transform: { maxWidth: 160 }) } originalUnitPriceSet { presentmentMoney { amount } } discountedTotalSet { presentmentMoney { amount } } }
  lineItemsSubtotalPrice { presentmentMoney { amount } } totalDiscountsSet { presentmentMoney { amount } } totalShippingPriceSet { presentmentMoney { amount } }
  totalTaxSet { presentmentMoney { amount } } totalPriceSet { presentmentMoney { amount } }
  warnings { message } alerts { title }
`;
export const DRAFT_CALCULATE = `mutation DraftOrderCalculate($input: DraftOrderInput!) { result: draftOrderCalculate(input: $input) { calculatedDraftOrder { ${CALCULATED_FIELDS} } ${USER_ERRORS} } }`;
export const DRAFT_CREATE = `mutation DraftOrderCreate($input: DraftOrderInput!) { result: draftOrderCreate(input: $input) { draftOrder { id name } ${USER_ERRORS} } }`;
export const DRAFT_UPDATE = `mutation DraftOrderUpdate($id: ID!, $input: DraftOrderInput!) { result: draftOrderUpdate(id: $id, input: $input) { draftOrder { id } ${USER_ERRORS} } }`;
export const DRAFT_COMPLETE = `mutation DraftOrderComplete($id: ID!) { result: draftOrderComplete(id: $id) { draftOrder { order { legacyResourceId name } } ${USER_ERRORS} } }`;
export const DRAFT_DELETE = `mutation DraftOrderDelete($input: DraftOrderDeleteInput!) { result: draftOrderDelete(input: $input) { ${USER_ERRORS} } }`;
export const PAYMENT_TERMS_QUERY = `query PaymentTermsTemplates { paymentTermsTemplates { id paymentTermsType dueInDays } }`;

export const LOOKUP_PRODUCTS = `query OrderLookupProducts($q: String) {
  shop { enabledPresentmentCurrencies }
  products(first: 20, query: $q, sortKey: TITLE) { nodes {
    id title status featuredMedia { preview { image { url(transform: { maxWidth: 120 }) } } }
    variants(first: 50) { nodes { id title sku price inventoryQuantity inventoryItem { tracked } image { url(transform: { maxWidth: 120 }) } } }
  } }
}`;
export const LOOKUP_CUSTOMERS = `query OrderLookupCustomers($q: String) {
  shop { enabledPresentmentCurrencies }
  customers(first: 15, query: $q) { nodes {
    id displayName numberOfOrders defaultEmailAddress { emailAddress } defaultPhoneNumber { phoneNumber } defaultAddress { formatted(withName: false) }
  } }
}`;

// ---------- ids ----------

export const orderGid = (legacyId: string) => `gid://shopify/Order/${legacyId}`;
export const legacyOf = (gid: string) => gid.slice(gid.lastIndexOf('/') + 1);
export const erpOrderId = (shopId: number, gid: string) => `${shopId}-${legacyOf(gid)}`;

// ---------- búsqueda ----------

const TAB_QUERIES: Record<OrderTab, string | null> = {
  all: null,
  unfulfilled: '(fulfillment_status:unshipped OR fulfillment_status:partial) AND status:open',
  unpaid: '(financial_status:pending OR financial_status:authorized OR financial_status:partially_paid OR financial_status:expired) AND status:open',
  open: 'status:open',
  archived: 'status:closed',
};

/** Pedidos por preparar y por cobrar (como las pestañas de la lista) para el inicio. */
export const PENDING_COUNTS_QUERY = /* GraphQL */ `
  query OrderPendingCounts($fulfill: String!, $unpaid: String!) {
    toFulfill: ordersCount(query: $fulfill, limit: 10000) { count }
    unpaid: ordersCount(query: $unpaid, limit: 10000) { count }
  }
`;
export const OPEN_DRAFTS_COUNT_QUERY = /* GraphQL */ `
  query OpenDraftsCount {
    draftOrdersCount(query: "status:open", limit: 10000) { count }
  }
`;
export type PendingCountsResponse = { toFulfill: { count: number } | null; unpaid: { count: number } | null };

/** Búsqueda de Shopify para la pestaña y el texto (las comillas del usuario no rompen la consulta). */
export function ordersSearch(tab: OrderTab, q: string | undefined): string | null {
  const text = q?.replace(/["\\()]/g, ' ').replace(/\s+/g, ' ').trim();
  const parts = [TAB_QUERIES[tab], text ? `(${text})` : null].filter(Boolean);
  return parts.length ? parts.join(' AND ') : null;
}

// ---------- listado ----------

const num = (m: Money | PMoney | null | undefined) => Number((m && 'shopMoney' in m ? m.shopMoney.amount : m?.presentmentMoney.amount) ?? 0);

/** Canal de venta en español ("Draft Orders" es "Pedidos preliminares" en Shopify). */
const CHANNELS: Record<string, string> = {
  'Draft Orders': 'Pedidos preliminares',
  'Online Store': 'Tienda online',
  'Point of Sale': 'Punto de venta',
  'Shop': 'Shop',
};
export function channelLabel(o: Pick<ShopifyOrderListNode, 'channelInformation' | 'app'>): string | null {
  const name = o.channelInformation?.channelDefinition?.channelName ?? o.app?.name ?? null;
  return name ? (CHANNELS[name] ?? name) : null;
}

export function toListItem(shop: OrderShopRef, o: ShopifyOrderListNode): OrderListItem {
  const pending = o.fulfillmentOrders.nodes.filter((f) => f.status === 'OPEN' || f.status === 'IN_PROGRESS' || f.status === 'SCHEDULED');
  const fulfillBy = pending.map((f) => f.fulfillBy).filter((d): d is string => !!d).sort()[0] ?? null;
  const lastFulfillment = [...o.fulfillments].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  return {
    id: erpOrderId(shop.id, o.id),
    shop,
    name: o.name,
    createdAt: o.createdAt,
    customer: o.customer?.displayName ?? null,
    channel: channelLabel(o),
    total: { amount: num(o.totalPriceSet), currency: o.totalPriceSet.shopMoney.currencyCode ?? '' },
    financialStatus: o.displayFinancialStatus,
    fulfillmentStatus: o.displayFulfillmentStatus,
    returnStatus: o.returnStatus,
    deliveryStatus: lastFulfillment?.displayStatus ?? null,
    deliveryMethod: o.fulfillmentOrders.nodes[0]?.deliveryMethod?.methodType ?? null,
    fulfillBy,
    itemsCount: o.currentSubtotalLineItemsQuantity,
    tags: o.tags,
    cancelled: o.cancelledAt !== null,
    closed: o.closed,
    test: o.test,
  };
}

// ---------- detalle ----------

const decode = (s: string) =>
  s
    .replace(/<[^>]*>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .trim();

const items = (n: string) => (n === '1' ? '1 artículo' : `${n} artículos`);

/** Mensajes de la cronología de Shopify (llegan en inglés) en español. Lo desconocido se muestra tal cual. */
const EVENT_TRANSLATIONS: [RegExp, (...m: string[]) => string][] = [
  [/^(.+) created this order for (.+) from draft order (#\S+?)\.?$/, (u, c, d) => `${u} creó este pedido para ${c} a partir del pedido preliminar ${d}.`],
  [/^(.+) created this order from draft order (#\S+?)\.?$/, (u, d) => `${u} creó este pedido a partir del pedido preliminar ${d}.`],
  [/^Order confirmation email was sent to (.+?)\.?$/, (c) => `Se envió un correo electrónico de confirmación de pedido a ${c}.`],
  [/^(.+) manually marked (.+?) as paid for this order\.?$/, (u, a) => `${u} marcó manualmente ${a} como pagado para este pedido.`],
  [/^(.+) marked this order as paid\.?$/, (u) => `${u} marcó este pedido como pagado.`],
  [/^Confirmation (#\S+?) was generated for this order\.?$/, (n) => `Se generó la confirmación ${n} para este pedido.`],
  [/^(.+) edited the shipping address of this order\.?$/, (u) => `${u} editó la dirección de envío de este pedido.`],
  [/^(.+) edited the billing address of this order\.?$/, (u) => `${u} editó la dirección de facturación de este pedido.`],
  [/^(.+) edited the email of this order\.?$/, (u) => `${u} editó el correo electrónico de este pedido.`],
  [/^(.+) sent an address confirmation email to (.+?)\.?$/, (u, c) => `${u} envió un correo electrónico de confirmación de la dirección a ${c}.`],
  [/^(.+) sent an? (.+?) email to (.+?)\.?$/, (u, k, c) => `${u} envió un correo electrónico (${k}) a ${c}.`],
  [/^(.+) fulfilled (\d+) items? from (.+?)\.?$/, (u, n, l) => `${u} preparó ${items(n)} de ${l}.`],
  [/^(.+) fulfilled (\d+) items?\.?$/, (u, n) => `${u} preparó ${items(n)}.`],
  [/^(.+) marked (\d+) items? as fulfilled\.?$/, (u, n) => `${u} marcó ${items(n)} como preparados.`],
  [/^(.+) archived this order\.?$/, (u) => `${u} archivó este pedido.`],
  [/^(.+) unarchived this order\.?$/, (u) => `${u} desarchivó este pedido.`],
  [/^This order was archived\.?$/, () => 'Este pedido se archivó.'],
  [/^This order was unarchived\.?$/, () => 'Este pedido se desarchivó.'],
  [/^(.+) canceled this order\.?$|^(.+) cancelled this order\.?$/, (a, b) => `${a ?? b} canceló este pedido.`],
  [/^This order was canceled\.?$|^This order was cancelled\.?$/, () => 'Este pedido se canceló.'],
  [/^(.+) restocked (\d+) items?\.?$/, (u, n) => `${u} reabasteció ${items(n)}.`],
  [/^(.+) refunded (.+?) on (.+?)\.?$/, (u, a, g) => `${u} reembolsó ${a} con ${g}.`],
  [/^(.+) refunded (.+?)\.?$/, (u, a) => `${u} reembolsó ${a}.`],
  [/^(.+) captured (.+?) on (.+?)\.?$/, (u, a, g) => `${u} capturó ${a} con ${g}.`],
  [/^A (.+?) payment is pending on (.+?)\.?$/, (a, g) => `Hay un pago pendiente de ${a} con ${g}.`],
  [/^A (.+?) payment was processed on (.+?)\.?$/, (a, g) => `Se procesó un pago de ${a} con ${g}.`],
  [/^(.+) added a note to this order\.?$/, (u) => `${u} agregó una nota a este pedido.`],
  [/^(.+) changed the note on this order\.?$|^(.+) edited the note on this order\.?$/, (a, b) => `${a ?? b} editó la nota de este pedido.`],
  [/^(.+) removed the note from this order\.?$/, (u) => `${u} eliminó la nota de este pedido.`],
  [/^(.+) added the tags? (.+?) to this order\.?$/, (u, t) => `${u} agregó la etiqueta ${t} a este pedido.`],
  [/^(.+) removed the tags? (.+?) from this order\.?$/, (u, t) => `${u} quitó la etiqueta ${t} de este pedido.`],
  [/^(.+) edited this order\.?$/, (u) => `${u} editó este pedido.`],
];

export function translateEvent(message: string): string | null {
  const text = decode(message);
  // Eventos internos de Shopify que su propio admin no muestra.
  if (!text || /^Unknown event|^Received new order/i.test(text)) return null;
  for (const [re, fn] of EVENT_TRANSLATIONS) {
    const m = re.exec(text);
    if (m) return fn(...m.slice(1));
  }
  return text;
}

export function toEvents(nodes: ShopifyOrderDetail['events']['nodes']): OrderEvent[] {
  return nodes.flatMap((e) => {
    const text = translateEvent(e.message);
    return text ? [{ id: e.id, at: e.createdAt, text }] : [];
  });
}

/** "https://admin.shopify.com/store/{tienda}/orders/{id}" a partir de "{tienda}.myshopify.com". */
export function adminUrl(domain: string | null, legacyId: string, section: 'orders' | 'draft_orders' = 'orders'): string | null {
  const handle = domain?.endsWith('.myshopify.com') ? domain.slice(0, -'.myshopify.com'.length) : null;
  return handle ? `https://admin.shopify.com/store/${handle}/${section}/${legacyId}` : null;
}

export function toDetail(
  shop: OrderShopRef & { currency: string; timezone: string | null; domain: string | null },
  o: ShopifyOrderDetail,
  extra: { customerErpId: number | null; newer: string | null; older: string | null },
): OrderDetail {
  const list = toListItem(shop, { ...o, fulfillmentOrders: { nodes: o.fulfillmentOrders.nodes } });
  const lines = o.lineItems.nodes.filter((l) => l.currentQuantity > 0 || l.quantity > 0);
  return {
    id: list.id,
    shop: { id: shop.id, name: shop.name, currency: shop.currency, timezone: shop.timezone },
    name: o.name,
    adminUrl: adminUrl(shop.domain, o.legacyResourceId),
    createdAt: o.createdAt,
    channel: list.channel,
    financialStatus: o.displayFinancialStatus,
    fulfillmentStatus: o.displayFulfillmentStatus,
    returnStatus: o.returnStatus,
    cancelledAt: o.cancelledAt,
    cancelReason: o.cancelReason,
    closed: o.closed,
    test: o.test,
    customer: o.customer
      ? {
          name: o.customer.displayName,
          email: o.customer.email,
          phone: o.customer.phone,
          ordersCount: Number(o.customer.numberOfOrders) || 0,
          erpId: extra.customerErpId,
        }
      : null,
    email: o.email,
    phone: o.phone,
    note: o.note,
    tags: o.tags,
    shippingAddress: o.shippingAddress?.formatted.length ? o.shippingAddress.formatted : null,
    billingAddress: o.billingAddress?.formatted.length ? o.billingAddress.formatted : null,
    lineItems: lines.map((l) => ({
      id: l.id,
      title: l.title,
      variantTitle: l.variantTitle && l.variantTitle !== 'Default Title' ? l.variantTitle : null,
      sku: l.sku || null,
      quantity: l.currentQuantity,
      unfulfilledQuantity: l.unfulfilledQuantity,
      unitPrice: num(l.discountedUnitPriceAfterAllDiscountsSet),
      originalUnitPrice: num(l.originalUnitPriceSet),
      total: num(l.discountedTotalSet),
      image: l.image?.url ?? null,
      productId: l.product?.legacyResourceId ?? null,
    })),
    fulfillmentOrders: o.fulfillmentOrders.nodes
      .filter((f) => f.status !== 'CLOSED' && f.status !== 'CANCELLED' && f.lineItems.nodes.some((l) => l.remainingQuantity > 0))
      .map((f) => ({
        id: f.id,
        status: f.status,
        location: f.assignedLocation?.name ?? null,
        deliveryMethod: f.deliveryMethod?.methodType ?? null,
        fulfillBy: f.fulfillBy,
        canFulfill: f.supportedActions.some((a) => a.action === 'CREATE_FULFILLMENT'),
        lineItems: f.lineItems.nodes.map((l) => ({ lineItemId: l.lineItem.id, remaining: l.remainingQuantity, total: l.totalQuantity })),
      })),
    fulfillments: o.fulfillments
      .filter((f) => f.status !== 'CANCELLED')
      .map((f) => ({
        id: f.id,
        name: f.name,
        status: f.status,
        displayStatus: f.displayStatus,
        createdAt: f.createdAt,
        location: f.location?.name ?? null,
        tracking: f.trackingInfo,
        lineItems: f.fulfillmentLineItems.nodes.map((l) => ({ lineItemId: l.lineItem.id, quantity: l.quantity })),
      }))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    payment: {
      currency: shop.currency,
      itemsCount: o.currentSubtotalLineItemsQuantity,
      subtotal: num(o.subtotalPriceSet),
      discounts: num(o.totalDiscountsSet),
      discountCodes: o.discountCodes,
      shipping: num(o.totalShippingPriceSet),
      shippingTitle: o.shippingLine?.title ?? null,
      taxes: num(o.totalTaxSet),
      total: num(o.totalPriceSet),
      paid: num(o.totalReceivedSet),
      refunded: num(o.totalRefundedSet),
      outstanding: num(o.totalOutstandingSet),
      gateways: o.paymentGatewayNames,
    },
    canMarkAsPaid: o.canMarkAsPaid,
    risk: o.risk?.recommendation ?? null,
    events: toEvents(o.events.nodes),
    newer: extra.newer ? `${shop.id}-${extra.newer}` : null,
    older: extra.older ? `${shop.id}-${extra.older}` : null,
  };
}

// ---------- indicadores ----------

/** Filas de ShopifyQL (TIMESERIES hour WITH TOTALS): totales y valores por hora de cada columna. */
export function metricSeries(rows: Record<string, string | null>[], column: string): { total: number | null; points: number[] } {
  if (!rows.length) return { total: null, points: [] };
  const totals = rows[0]![`${column}__totals`];
  const points = rows.map((r) => Number(r[column] ?? 0) || 0);
  return { total: totals == null ? points.reduce((a, b) => a + b, 0) : Number(totals), points };
}

/** Segundos medios entre el pedido y cada preparación hecha desde `since`. null = no hubo. */
export function averageFulfillTime(nodes: { createdAt: string; fulfillments: { createdAt: string }[] }[], since: Date): number | null {
  const waits = nodes.flatMap((o) =>
    o.fulfillments.filter((f) => new Date(f.createdAt) >= since).map((f) => (new Date(f.createdAt).getTime() - new Date(o.createdAt).getTime()) / 1000),
  );
  return waits.length ? Math.round(waits.reduce((a, b) => a + b, 0) / waits.length) : null;
}

/** Inicio del día de hoy en la zona horaria de la tienda (como "SINCE today" de ShopifyQL). */
export function startOfTodayIn(timezone: string | null, now = new Date()): Date {
  const tz = timezone ?? 'UTC';
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  const wall = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
  const offset = wall - Math.floor(now.getTime() / 1000) * 1000;
  return new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)) - offset);
}

// ---------- crear pedido ----------

type Draft = z.output<typeof orderDraftSchema>;

type DraftDiscount = { type: 'PERCENTAGE' | 'FIXED_AMOUNT'; value: number; reason: string };
const discountIn = (d: DraftDiscount) => ({ valueType: d.type, value: d.value, title: d.reason || undefined, description: d.reason || undefined });

/**
 * DraftOrderInput de Shopify a partir del borrador del ERP.
 * Al guardar un borrador que ya existe (`update`), lo que se quitó va en null para que Shopify lo borre, y el
 * cliente solo se manda si cambió: así no se pisan la dirección ni la empresa que tenía.
 */
export function toDraftInput(draft: Draft, currency: string, update?: { customerChanged: boolean }): Record<string, unknown> {
  const moneyIn = (amount: number) => ({ amount: amount.toFixed(2), currencyCode: currency });
  const customer = draft.customerId ? { purchasingEntity: { customerId: draft.customerId }, useCustomerDefaultAddress: true } : update ? { purchasingEntity: null } : {};
  return {
    lineItems: draft.lineItems.map((l) =>
      l.kind === 'variant'
        ? {
            variantId: l.variantId,
            quantity: l.quantity,
            ...(l.priceOverride !== null ? { priceOverride: moneyIn(l.priceOverride) } : {}),
            ...(l.discount ? { appliedDiscount: discountIn(l.discount) } : {}),
          }
        : {
            title: l.title,
            originalUnitPriceWithCurrency: moneyIn(l.price),
            quantity: l.quantity,
            taxable: l.taxable,
            requiresShipping: l.requiresShipping,
            ...(l.weight ? { weight: l.weight } : {}),
            ...(l.discount ? { appliedDiscount: discountIn(l.discount) } : {}),
          },
    ),
    ...(!update || update.customerChanged ? customer : {}),
    ...(draft.note || update ? { note: draft.note } : {}),
    tags: draft.tags,
    ...(draft.discount ? { appliedDiscount: discountIn(draft.discount) } : update ? { appliedDiscount: null } : {}),
    ...(draft.shipping ? { shippingLine: { title: draft.shipping.title, priceWithCurrency: moneyIn(draft.shipping.price) } } : update ? { shippingLine: null } : {}),
    presentmentCurrencyCode: currency,
  };
}

export type ShopifyCalculated = {
  presentmentCurrencyCode: string;
  taxesIncluded: boolean;
  totalQuantityOfLineItems: number;
  lineItems: {
    title: string;
    variantTitle: string | null;
    sku: string | null;
    quantity: number;
    custom: boolean;
    image: { url: string } | null;
    originalUnitPriceSet: PMoney;
    discountedTotalSet: PMoney;
  }[];
  /** Suma de las líneas, antes del descuento del pedido. */
  lineItemsSubtotalPrice: PMoney;
  totalDiscountsSet: PMoney;
  totalShippingPriceSet: PMoney;
  totalTaxSet: PMoney;
  totalPriceSet: PMoney;
  warnings: { message: string }[];
  alerts: { title: string }[];
};

export function toCalculation(c: ShopifyCalculated): OrderCalculation {
  return {
    currency: c.presentmentCurrencyCode,
    lineItems: c.lineItems.map((l) => ({
      title: l.title,
      variantTitle: l.variantTitle && l.variantTitle !== 'Default Title' ? l.variantTitle : null,
      sku: l.sku || null,
      quantity: l.quantity,
      unitPrice: num(l.originalUnitPriceSet),
      total: num(l.discountedTotalSet),
      image: l.image?.url ?? null,
      custom: l.custom,
    })),
    itemsCount: c.totalQuantityOfLineItems,
    subtotal: num(c.lineItemsSubtotalPrice),
    discount: num(c.totalDiscountsSet),
    shipping: num(c.totalShippingPriceSet),
    taxes: num(c.totalTaxSet),
    taxesIncluded: c.taxesIncluded,
    total: num(c.totalPriceSet),
    warnings: [...new Set([...c.warnings.map((w) => w.message), ...c.alerts.map((a) => a.title)])],
  };
}

/** Plantilla de Shopify para las condiciones elegidas ("NET_30" = neto a 30 días). */
export function termsTemplate(templates: { id: string; paymentTermsType: string; dueInDays: number | null }[], terms: OrderPaymentTerms) {
  const [type, days] = terms.split('_') as [string, string | undefined];
  return templates.find((t) => t.paymentTermsType === type && (days ? t.dueInDays === Number(days) : true)) ?? null;
}

// ---------- buscadores ----------

type LookupProductNode = {
  id: string;
  title: string;
  status: string;
  featuredMedia: { preview: { image: { url: string } | null } | null } | null;
  variants: { nodes: { id: string; title: string; sku: string | null; price: string; inventoryQuantity: number | null; inventoryItem: { tracked: boolean } | null; image: { url: string } | null }[] };
};

export function toLookupProducts(nodes: LookupProductNode[]): OrderLookupProduct[] {
  return nodes
    .filter((p) => p.status === 'ACTIVE' || p.status === 'DRAFT')
    .map((p) => ({
      id: p.id,
      title: p.title,
      image: p.featuredMedia?.preview?.image?.url ?? null,
      variants: p.variants.nodes.map((v) => ({
        id: v.id,
        title: v.title === 'Default Title' ? p.title : v.title,
        sku: v.sku || null,
        price: Number(v.price),
        available: v.inventoryItem?.tracked === false ? null : (v.inventoryQuantity ?? null),
        image: v.image?.url ?? null,
      })),
    }));
}

type LookupCustomerNode = {
  id: string;
  displayName: string;
  numberOfOrders: string;
  defaultEmailAddress: { emailAddress: string } | null;
  defaultPhoneNumber: { phoneNumber: string } | null;
  defaultAddress: { formatted: string[] } | null;
};

export function toLookupCustomers(nodes: LookupCustomerNode[]): OrderLookupCustomer[] {
  return nodes.map((c) => ({
    id: c.id,
    name: c.displayName,
    email: c.defaultEmailAddress?.emailAddress ?? null,
    phone: c.defaultPhoneNumber?.phoneNumber ?? null,
    ordersCount: Number(c.numberOfOrders) || 0,
    address: c.defaultAddress?.formatted.length ? c.defaultAddress.formatted : null,
  }));
}

// ---------- errores ----------

/** Mensajes de Shopify más comunes, en español. */
const TRANSLATIONS: [RegExp, string][] = [
  [/line ?items? (?:can't|cannot) be (?:blank|empty)|at least one line item/i, 'Agrega al menos un producto.'],
  [/variant.*(?:not found|does not exist|invalid)/i, 'Uno de los productos ya no existe en Shopify.'],
  [/(?:not enough|insufficient) inventory|out of stock/i, 'No hay suficiente inventario de uno de los productos.'],
  [/email is invalid/i, 'El correo electrónico no es válido.'],
  [/order (?:has already been|is already) (?:paid|marked as paid)/i, 'Este pedido ya está pagado.'],
  [/already (?:been )?(?:fulfilled|closed)/i, 'Esto ya se preparó.'],
  [/(?:has already been|is already) cancell?ed/i, 'Este pedido ya está cancelado.'],
  [/cannot (?:be )?cancel/i, 'Shopify no permite cancelar este pedido.'],
  [/currency.*not (?:supported|enabled)|invalid currency/i, 'Esa moneda no está activa en la tienda.'],
];
export const translateOrderError = (message: string) => TRANSLATIONS.find(([re]) => re.test(message))?.[1] ?? message;

// ---------- exportar ----------

/** Celda CSV: entre comillas y sin fórmulas (Excel ejecuta lo que empieza con = + - @). */
export const csvCell = (v: string | number | null) => {
  const s = v == null ? '' : String(v);
  const safe = typeof v === 'string' && /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};

export function toOrdersCsv(items: OrderListItem[], labels: { financial: Record<string, string>; fulfillment: Record<string, string>; delivery: Record<string, string>; method: Record<string, string> }): string {
  const header = ['Pedido', 'Fecha', 'Cliente', 'Canal', 'Total', 'Moneda', 'Estado del pago', 'Estado de preparación', 'Artículos', 'Estado de la entrega', 'Forma de entrega', 'Etiquetas', 'Tienda'];
  const rows = items.map((o) => [
    o.name,
    o.createdAt,
    o.customer,
    o.channel,
    o.total.amount,
    o.total.currency,
    o.financialStatus ? (labels.financial[o.financialStatus] ?? o.financialStatus) : null,
    labels.fulfillment[o.fulfillmentStatus] ?? o.fulfillmentStatus,
    o.itemsCount,
    o.deliveryStatus ? (labels.delivery[o.deliveryStatus] ?? o.deliveryStatus) : null,
    o.deliveryMethod ? (labels.method[o.deliveryMethod] ?? o.deliveryMethod) : null,
    o.tags.join(', '),
    o.shop.name,
  ]);
  // BOM: Excel abre bien las tildes.
  return '\ufeff' + [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
