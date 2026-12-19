import { orderDraftSchema } from '@erp/contracts';
import { describe, expect, it } from 'vitest';
import {
  adminUrl,
  averageFulfillTime,
  channelLabel,
  metricSeries,
  ordersSearch,
  type ShopifyOrderListNode,
  startOfTodayIn,
  termsTemplate,
  toCalculation,
  toDraftInput,
  toListItem,
  toLookupProducts,
  toOrdersCsv,
  translateEvent,
  translateOrderError,
} from './orders.queries.js';

const shop = { id: 344, name: 'Yisus Store' };
const node = (over: Partial<ShopifyOrderListNode> = {}): ShopifyOrderListNode => ({
  id: 'gid://shopify/Order/19095643881546',
  name: '#1001',
  createdAt: '2026-12-19T00:45:31Z',
  closed: false,
  cancelledAt: null,
  test: false,
  displayFinancialStatus: 'PAID',
  displayFulfillmentStatus: 'UNFULFILLED',
  returnStatus: 'NO_RETURN',
  tags: ['vip'],
  currentSubtotalLineItemsQuantity: 2,
  totalPriceSet: { shopMoney: { amount: '24.95', currencyCode: 'USD' } },
  customer: { displayName: 'Jesus Paz' },
  channelInformation: null,
  app: { name: 'Draft Orders' },
  fulfillments: [],
  fulfillmentOrders: { nodes: [{ status: 'OPEN', fulfillBy: null, deliveryMethod: { methodType: 'SHIPPING' } }] },
  ...over,
});

describe('ordersSearch', () => {
  it('arma la búsqueda de Shopify de cada pestaña', () => {
    expect(ordersSearch('all', undefined)).toBeNull();
    expect(ordersSearch('open', undefined)).toBe('status:open');
    expect(ordersSearch('archived', undefined)).toBe('status:closed');
    expect(ordersSearch('unfulfilled', undefined)).toBe('(fulfillment_status:unshipped OR fulfillment_status:partial) AND status:open');
  });
  it('agrega el texto sin dejar que rompa la consulta', () => {
    expect(ordersSearch('all', 'jesus')).toBe('(jesus)');
    expect(ordersSearch('open', 'a" OR (b\\')).toBe('status:open AND (a OR b)');
  });
});

describe('toListItem', () => {
  it('traduce un pedido de Shopify a la fila de la lista', () => {
    expect(toListItem(shop, node())).toEqual({
      id: '344-19095643881546',
      shop,
      name: '#1001',
      createdAt: '2026-12-19T00:45:31Z',
      customer: 'Jesus Paz',
      channel: 'Pedidos preliminares',
      total: { amount: 24.95, currency: 'USD' },
      financialStatus: 'PAID',
      fulfillmentStatus: 'UNFULFILLED',
      returnStatus: 'NO_RETURN',
      deliveryStatus: null,
      deliveryMethod: 'SHIPPING',
      fulfillBy: null,
      itemsCount: 2,
      tags: ['vip'],
      cancelled: false,
      closed: false,
      test: false,
    });
  });
  it('usa la última preparación y la fecha límite más próxima de lo pendiente', () => {
    const item = toListItem(
      shop,
      node({
        fulfillments: [
          { displayStatus: 'IN_TRANSIT', createdAt: '2026-12-10T00:00:00Z' },
          { displayStatus: 'DELIVERED', createdAt: '2026-12-12T00:00:00Z' },
        ],
        fulfillmentOrders: {
          nodes: [
            { status: 'CLOSED', fulfillBy: '2026-12-01T00:00:00Z', deliveryMethod: null },
            { status: 'OPEN', fulfillBy: '2026-12-20T00:00:00Z', deliveryMethod: null },
            { status: 'OPEN', fulfillBy: '2026-12-19T00:00:00Z', deliveryMethod: null },
          ],
        },
      }),
    );
    expect(item.deliveryStatus).toBe('DELIVERED');
    expect(item.fulfillBy).toBe('2026-12-19T00:00:00Z');
  });
  it('nombra el canal en español (o deja el de Shopify)', () => {
    expect(channelLabel({ channelInformation: { channelDefinition: { channelName: 'Online Store' } }, app: null })).toBe('Tienda online');
    expect(channelLabel({ channelInformation: null, app: { name: 'Mi app' } })).toBe('Mi app');
    expect(channelLabel({ channelInformation: null, app: null })).toBeNull();
  });
});

describe('translateEvent', () => {
  it('traduce los eventos de la cronología y quita el HTML', () => {
    expect(translateEvent('Jesus Paz created this order for Jesus Paz from draft order <a href="https://x/admin/draft_orders/1">#D11</a>.')).toBe(
      'Jesus Paz creó este pedido para Jesus Paz a partir del pedido preliminar #D11.',
    );
    expect(translateEvent('Jesus Paz (&quot;Yisus Store&quot; &lt;tienda@example.com&gt;) sent an address confirmation email to Ana (ana@example.com).')).toBe(
      'Jesus Paz ("Yisus Store" <tienda@example.com>) envió un correo electrónico de confirmación de la dirección a Ana (ana@example.com).',
    );
    expect(translateEvent('Jesus Paz manually marked $24.95 USD as paid for this order.')).toBe('Jesus Paz marcó manualmente $24.95 USD como pagado para este pedido.');
    expect(translateEvent('Ana fulfilled 1 item from Shop location.')).toBe('Ana preparó 1 artículo de Shop location.');
    expect(translateEvent('Ana fulfilled 3 items from Shop location.')).toBe('Ana preparó 3 artículos de Shop location.');
    expect(translateEvent('Ana cancelled this order.')).toBe('Ana canceló este pedido.');
  });
  it('oculta lo que el admin de Shopify no muestra y deja lo desconocido en inglés', () => {
    expect(translateEvent('Unknown event Order#tax_finalization_capture_started...')).toBeNull();
    expect(translateEvent('Received new order <a href="x">#1001</a> by Ana.')).toBeNull();
    expect(translateEvent('Something new happened.')).toBe('Something new happened.');
  });
});

describe('indicadores', () => {
  it('lee los totales y los valores por hora de ShopifyQL', () => {
    const rows = [
      { hour: '2026-12-18T05:00:00Z', orders: '0', orders__totals: '3' },
      { hour: '2026-12-18T06:00:00Z', orders: '3', orders__totals: '3' },
    ];
    expect(metricSeries(rows, 'orders')).toEqual({ total: 3, points: [0, 3] });
    expect(metricSeries([], 'orders')).toEqual({ total: null, points: [] });
  });
  it('promedia el tiempo hasta cada preparación de hoy', () => {
    const since = new Date('2026-12-18T05:00:00Z');
    const orders = [
      { createdAt: '2026-12-18T06:00:00Z', fulfillments: [{ createdAt: '2026-12-18T08:00:00Z' }] },
      { createdAt: '2026-12-17T06:00:00Z', fulfillments: [{ createdAt: '2026-12-17T07:00:00Z' }, { createdAt: '2026-12-18T10:00:00Z' }] },
    ];
    // 2 h y 28 h → 15 h.
    expect(averageFulfillTime(orders, since)).toBe(15 * 3600);
    expect(averageFulfillTime([{ createdAt: '2026-12-18T06:00:00Z', fulfillments: [] }], since)).toBeNull();
  });
  it('calcula el inicio de hoy en la zona horaria de la tienda', () => {
    expect(startOfTodayIn('America/New_York', new Date('2026-12-19T01:30:00Z')).toISOString()).toBe('2026-12-18T05:00:00.000Z');
    expect(startOfTodayIn('America/Lima', new Date('2026-12-19T06:00:00Z')).toISOString()).toBe('2026-12-19T05:00:00.000Z');
    expect(startOfTodayIn(null, new Date('2026-12-19T06:00:00Z')).toISOString()).toBe('2026-12-19T00:00:00.000Z');
  });
});

describe('crear pedido', () => {
  const draft = orderDraftSchema.parse({
    lineItems: [
      { kind: 'variant', variantId: 'gid://shopify/ProductVariant/1', quantity: 2 },
      { kind: 'custom', title: 'Envoltura', price: 3.5, quantity: 1, requiresShipping: false },
    ],
    customerId: 'gid://shopify/Customer/7',
    discount: { type: 'PERCENTAGE', value: 10, reason: 'Cliente frecuente' },
    shipping: { title: 'Estándar', price: 5 },
    tags: ['erp'],
  });

  it('arma el DraftOrderInput de Shopify', () => {
    expect(toDraftInput(draft, 'PEN')).toEqual({
      lineItems: [
        { variantId: 'gid://shopify/ProductVariant/1', quantity: 2 },
        { title: 'Envoltura', originalUnitPriceWithCurrency: { amount: '3.50', currencyCode: 'PEN' }, quantity: 1, taxable: true, requiresShipping: false },
      ],
      purchasingEntity: { customerId: 'gid://shopify/Customer/7' },
      useCustomerDefaultAddress: true,
      tags: ['erp'],
      appliedDiscount: { valueType: 'PERCENTAGE', value: 10, title: 'Cliente frecuente', description: 'Cliente frecuente' },
      shippingLine: { title: 'Estándar', priceWithCurrency: { amount: '5.00', currencyCode: 'PEN' } },
      presentmentCurrencyCode: 'PEN',
    });
  });

  it('rechaza un porcentaje mayor que 100', () => {
    expect(orderDraftSchema.safeParse({ lineItems: [], discount: { type: 'PERCENTAGE', value: 150 } }).success).toBe(false);
    expect(orderDraftSchema.safeParse({ lineItems: [], discount: { type: 'FIXED_AMOUNT', value: 150 } }).success).toBe(true);
  });

  it('traduce el cálculo de Shopify (subtotal antes del descuento)', () => {
    const m = (amount: string) => ({ presentmentMoney: { amount } });
    expect(
      toCalculation({
        presentmentCurrencyCode: 'USD',
        taxesIncluded: false,
        totalQuantityOfLineItems: 3,
        lineItems: [
          { title: 'Cera', variantTitle: 'Default Title', sku: '', quantity: 2, custom: false, image: null, originalUnitPriceSet: m('24.95'), discountedTotalSet: m('49.9') },
        ],
        lineItemsSubtotalPrice: m('53.4'),
        totalDiscountsSet: m('5.34'),
        totalShippingPriceSet: m('5.0'),
        totalTaxSet: m('0.0'),
        totalPriceSet: m('53.06'),
        warnings: [{ message: 'Sin inventario' }],
        alerts: [{ title: 'Sin inventario' }],
      }),
    ).toEqual({
      currency: 'USD',
      lineItems: [{ title: 'Cera', variantTitle: null, sku: null, quantity: 2, unitPrice: 24.95, total: 49.9, image: null, custom: false }],
      itemsCount: 3,
      subtotal: 53.4,
      discount: 5.34,
      shipping: 5,
      taxes: 0,
      taxesIncluded: false,
      total: 53.06,
      warnings: ['Sin inventario'],
    });
  });

  it('elige la plantilla de condiciones de pago', () => {
    const templates = [
      { id: 'gid://shopify/PaymentTermsTemplate/1', paymentTermsType: 'RECEIPT', dueInDays: null },
      { id: 'gid://shopify/PaymentTermsTemplate/2', paymentTermsType: 'NET', dueInDays: 7 },
      { id: 'gid://shopify/PaymentTermsTemplate/4', paymentTermsType: 'NET', dueInDays: 30 },
    ];
    expect(termsTemplate(templates, 'RECEIPT')?.id).toBe('gid://shopify/PaymentTermsTemplate/1');
    expect(termsTemplate(templates, 'NET_30')?.id).toBe('gid://shopify/PaymentTermsTemplate/4');
    expect(termsTemplate(templates, 'NET_90')).toBeNull();
  });

  it('lista las variantes (sin "Default Title" y sin inventario si no se lleva)', () => {
    const products = toLookupProducts([
      {
        id: 'gid://shopify/Product/1',
        title: 'Cera',
        status: 'ACTIVE',
        featuredMedia: null,
        variants: { nodes: [{ id: 'gid://shopify/ProductVariant/1', title: 'Default Title', sku: '', price: '9.95', inventoryQuantity: 4, inventoryItem: { tracked: false }, image: null }] },
      },
      { id: 'gid://shopify/Product/2', title: 'Archivado', status: 'ARCHIVED', featuredMedia: null, variants: { nodes: [] } },
    ]);
    expect(products).toEqual([
      { id: 'gid://shopify/Product/1', title: 'Cera', image: null, variants: [{ id: 'gid://shopify/ProductVariant/1', title: 'Cera', sku: null, price: 9.95, available: null, image: null }] },
    ]);
  });
});

describe('otros', () => {
  it('enlaza al pedido en el admin de Shopify', () => {
    expect(adminUrl('yisus-store.myshopify.com', '123')).toBe('https://admin.shopify.com/store/yisus-store/orders/123');
    expect(adminUrl(null, '123')).toBeNull();
  });
  it('exporta a CSV sin fórmulas y con tildes legibles en Excel', () => {
    const csv = toOrdersCsv([toListItem(shop, node({ customer: { displayName: '=HYPERLINK("x")' } }))], {
      financial: { PAID: 'Pagado' },
      fulfillment: { UNFULFILLED: 'No preparado' },
      delivery: {},
      method: { SHIPPING: 'Envío' },
    });
    expect(csv.startsWith('\ufeff"Pedido","Fecha"')).toBe(true);
    expect(csv).toContain(`"#1001","2026-12-19T00:45:31Z","'=HYPERLINK(""x"")","Pedidos preliminares","24.95","USD","Pagado","No preparado","2","","Envío","vip","Yisus Store"`);
  });
  it('traduce los errores comunes de Shopify', () => {
    expect(translateOrderError('Not enough inventory for this item')).toBe('No hay suficiente inventario de uno de los productos.');
    expect(translateOrderError('Algo raro')).toBe('Algo raro');
  });
});
