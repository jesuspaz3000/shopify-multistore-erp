import type { DraftOrderDetail, DraftOrderDetailLine, DraftOrderListItem, DraftOrderTab, OrderShopRef } from '@erp/contracts';
import { adminUrl, csvCell as cell, erpOrderId, legacyOf, orderGid } from './orders.queries.js';

// Borradores (pedidos preliminares) en la Admin API de Shopify (2026-10). Funciones puras: se prueban solas.

type PMoney = { presentmentMoney: { amount: string; currencyCode?: string } };
const num = (m: PMoney | null | undefined) => Number(m?.presentmentMoney.amount ?? 0);

export type ShopifyDraftListNode = {
  id: string;
  name: string;
  updatedAt: string;
  status: string;
  poNumber: string | null;
  customer: { displayName: string } | null;
  purchasingEntity: { company?: { name: string } } | null;
  totalPriceSet: PMoney;
  order: { legacyResourceId: string } | null;
};

type ShopifyDiscount = { valueType: 'PERCENTAGE' | 'FIXED_AMOUNT'; value: number; title: string | null; description: string | null } | null;

export type ShopifyDraftDetail = Omit<ShopifyDraftListNode, 'customer' | 'order'> & {
  legacyResourceId: string;
  createdAt: string;
  note2: string | null;
  tags: string[];
  invoiceSentAt: string | null;
  presentmentCurrencyCode: string;
  customer: {
    id: string;
    displayName: string;
    numberOfOrders: string;
    defaultEmailAddress: { emailAddress: string } | null;
    defaultPhoneNumber: { phoneNumber: string } | null;
    defaultAddress: { formatted: string[] } | null;
  } | null;
  shippingAddress: { formatted: string[] } | null;
  order: { legacyResourceId: string; name: string } | null;
  appliedDiscount: ShopifyDiscount;
  shippingLine: { title: string; originalPriceSet: PMoney } | null;
  lineItems: {
    nodes: {
      title: string;
      variantTitle: string | null;
      sku: string | null;
      quantity: number;
      custom: boolean;
      taxable: boolean;
      requiresShipping: boolean;
      weight: { unit: 'KILOGRAMS' | 'GRAMS' | 'POUNDS' | 'OUNCES'; value: number } | null;
      appliedDiscount: ShopifyDiscount;
      priceOverride: { amount: string } | null;
      variant: { id: string; inventoryQuantity: number | null; inventoryItem: { tracked: boolean } | null; product: { title: string; hasOnlyDefaultVariant: boolean } } | null;
      originalUnitPriceSet: PMoney;
      image: { url: string } | null;
    }[];
  };
};

// ---------- consultas ----------

export const DRAFTS_QUERY = `query DraftOrdersList($first: Int!, $after: String, $query: String) {
  draftOrders(first: $first, after: $after, query: $query, sortKey: UPDATED_AT, reverse: true) {
    pageInfo { hasNextPage endCursor }
    nodes {
      id name updatedAt status poNumber
      customer { displayName }
      purchasingEntity { ... on PurchasingCompany { company { name } } }
      totalPriceSet { presentmentMoney { amount currencyCode } }
      order { legacyResourceId }
    }
  }
  draftOrdersCount(query: $query, limit: 10000) { count }
}`;

export const DRAFT_QUERY = `query DraftOrderDetail($id: ID!) {
  draftOrder(id: $id) {
    id legacyResourceId name createdAt updatedAt status poNumber note2 tags invoiceSentAt presentmentCurrencyCode
    customer { id displayName numberOfOrders defaultEmailAddress { emailAddress } defaultPhoneNumber { phoneNumber } defaultAddress { formatted(withName: false) } }
    purchasingEntity { ... on PurchasingCompany { company { name } } }
    shippingAddress { formatted(withName: false) }
    order { legacyResourceId name }
    totalPriceSet { presentmentMoney { amount } }
    appliedDiscount { valueType value title description }
    shippingLine { title originalPriceSet { presentmentMoney { amount } } }
    lineItems(first: 250) { nodes {
      title variantTitle sku quantity custom taxable requiresShipping weight { unit value }
      appliedDiscount { valueType value title description } priceOverride { amount }
      variant { id inventoryQuantity inventoryItem { tracked } product { title hasOnlyDefaultVariant } }
      originalUnitPriceSet { presentmentMoney { amount } } image { url(transform: { maxWidth: 160 }) }
    } }
  }
}`;

// ---------- ids y búsqueda ----------

export const draftGid = (legacyId: string) => `gid://shopify/DraftOrder/${legacyId}`;

const TAB_QUERIES: Record<DraftOrderTab, string | null> = {
  all: null,
  open: 'status:open',
  invoice_sent: 'status:invoice_sent',
  completed: 'status:completed',
};

export function draftsSearch(tab: DraftOrderTab, q: string | undefined): string | null {
  const text = q?.replace(/["\\()]/g, ' ').replace(/\s+/g, ' ').trim();
  const parts = [TAB_QUERIES[tab], text ? `(${text})` : null].filter(Boolean);
  return parts.length ? parts.join(' AND ') : null;
}

// ---------- traducción ----------

export function toDraftListItem(shop: OrderShopRef, d: ShopifyDraftListNode): DraftOrderListItem {
  return {
    id: erpOrderId(shop.id, d.id),
    shop,
    name: d.name,
    poNumber: d.poNumber || null,
    updatedAt: d.updatedAt,
    customer: d.customer?.displayName ?? null,
    company: d.purchasingEntity?.company?.name ?? null,
    status: d.status,
    total: { amount: num(d.totalPriceSet), currency: d.totalPriceSet.presentmentMoney.currencyCode ?? '' },
    orderId: d.order ? erpOrderId(shop.id, orderGid(d.order.legacyResourceId)) : null,
  };
}

const discountOf = (d: ShopifyDiscount) => (d && d.value > 0 ? { type: d.valueType, value: d.value, reason: d.title || d.description || '' } : null);

export function toDraftDetail(shop: OrderShopRef & { currency: string; domain: string | null }, d: ShopifyDraftDetail): DraftOrderDetail {
  const lines: DraftOrderDetailLine[] = d.lineItems.nodes.map((l) =>
    l.variant && !l.custom
      ? {
          kind: 'variant',
          variantId: l.variant.id,
          productTitle: l.variant.product.title,
          variantTitle: l.variant.product.hasOnlyDefaultVariant ? null : l.variantTitle,
          sku: l.sku || null,
          price: num(l.originalUnitPriceSet),
          available: l.variant.inventoryItem?.tracked === false ? null : (l.variant.inventoryQuantity ?? null),
          image: l.image?.url ?? null,
          quantity: l.quantity,
          priceOverride: l.priceOverride ? Number(l.priceOverride.amount) : null,
          discount: discountOf(l.appliedDiscount),
        }
      : {
          kind: 'custom',
          title: l.title,
          price: num(l.originalUnitPriceSet),
          quantity: l.quantity,
          taxable: l.taxable,
          requiresShipping: l.requiresShipping,
          weight: l.weight && l.weight.value > 0 ? { value: l.weight.value, unit: l.weight.unit } : null,
          discount: discountOf(l.appliedDiscount),
        },
  );
  const c = d.customer;
  return {
    id: erpOrderId(shop.id, d.id),
    shop: { id: shop.id, name: shop.name, currency: shop.currency },
    name: d.name,
    status: d.status,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
    invoiceSentAt: d.invoiceSentAt,
    order: d.order ? { id: erpOrderId(shop.id, orderGid(d.order.legacyResourceId)), name: d.order.name } : null,
    adminUrl: adminUrl(shop.domain, legacyOf(d.id), 'draft_orders'),
    company: d.purchasingEntity?.company?.name ?? null,
    customer: c
      ? {
          id: c.id,
          name: c.displayName,
          email: c.defaultEmailAddress?.emailAddress ?? null,
          phone: c.defaultPhoneNumber?.phoneNumber ?? null,
          ordersCount: Number(c.numberOfOrders) || 0,
          // La dirección de este borrador (puede no ser la predeterminada del cliente).
          address: d.shippingAddress?.formatted.length ? d.shippingAddress.formatted : (c.defaultAddress?.formatted ?? null),
        }
      : null,
    lines,
    note: d.note2 ?? '',
    tags: d.tags,
    discount: discountOf(d.appliedDiscount),
    shipping: d.shippingLine ? { title: d.shippingLine.title, price: num(d.shippingLine.originalPriceSet) } : null,
    currency: d.presentmentCurrencyCode === shop.currency ? null : d.presentmentCurrencyCode,
  };
}

// ---------- exportar ----------

export function toDraftsCsv(items: DraftOrderListItem[], statusLabels: Record<string, string>): string {
  const header = ['Pedido preliminar', 'Número de orden de compra', 'Fecha', 'Cliente', 'Empresa', 'Estado', 'Total', 'Moneda', 'Tienda'];
  const rows = items.map((d) => [d.name, d.poNumber, d.updatedAt, d.customer, d.company, statusLabels[d.status] ?? d.status, d.total.amount, d.total.currency, d.shop.name]);
  return '\ufeff' + [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}
