import { orderDraftSchema } from '@erp/contracts';
import { describe, expect, it } from 'vitest';
import { draftsSearch, type ShopifyDraftDetail, type ShopifyDraftListNode, toDraftDetail, toDraftListItem, toDraftsCsv } from './drafts.queries.js';
import { toDraftInput } from './orders.queries.js';

const shop = { id: 344, name: 'Yisus Store' };

const listNode = (over: Partial<ShopifyDraftListNode> = {}): ShopifyDraftListNode => ({
  id: 'gid://shopify/DraftOrder/1633684586570',
  name: '#D9',
  updatedAt: '2026-11-27T14:04:05Z',
  status: 'OPEN',
  poNumber: null,
  customer: { displayName: 'Karine Ruby' },
  purchasingEntity: { company: { name: 'Snowdevil' } },
  totalPriceSet: { presentmentMoney: { amount: '693.45', currencyCode: 'USD' } },
  order: null,
  ...over,
});

const detail = (over: Partial<ShopifyDraftDetail> = {}): ShopifyDraftDetail => ({
  ...listNode(),
  legacyResourceId: '1633684586570',
  createdAt: '2026-11-27T14:04:05Z',
  note2: null,
  tags: ['Shipping Discount'],
  invoiceSentAt: null,
  presentmentCurrencyCode: 'USD',
  customer: {
    id: 'gid://shopify/Customer/7',
    displayName: 'Karine Ruby',
    numberOfOrders: '2',
    defaultEmailAddress: { emailAddress: 'karine@example.com' },
    defaultPhoneNumber: null,
    defaultAddress: { formatted: ['Calle 1', 'Ottawa'] },
  },
  shippingAddress: { formatted: ['Almacén 9', 'Toronto'] },
  order: null,
  appliedDiscount: { valueType: 'FIXED_AMOUNT', value: 5, title: null, description: 'Fidelidad' },
  shippingLine: { title: 'Express', originalPriceSet: { presentmentMoney: { amount: '12.0' } } },
  lineItems: {
    nodes: [
      {
        title: 'The Complete Snowboard',
        variantTitle: 'Sunset',
        sku: '',
        quantity: 2,
        custom: false,
        taxable: true,
        requiresShipping: true,
        weight: { unit: 'POUNDS', value: 10 },
        appliedDiscount: { valueType: 'PERCENTAGE', value: 10, title: 'Promo', description: null },
        priceOverride: { amount: '600.0' },
        variant: { id: 'gid://shopify/ProductVariant/1', inventoryQuantity: 10, inventoryItem: { tracked: true }, product: { title: 'The Complete Snowboard', hasOnlyDefaultVariant: false } },
        originalUnitPriceSet: { presentmentMoney: { amount: '699.95' } },
        image: { url: 'https://cdn/x.jpg' },
      },
      {
        title: 'Custom Snowboard',
        variantTitle: null,
        sku: null,
        quantity: 1,
        custom: true,
        taxable: false,
        requiresShipping: true,
        weight: { unit: 'GRAMS', value: 0 },
        appliedDiscount: null,
        priceOverride: null,
        variant: null,
        originalUnitPriceSet: { presentmentMoney: { amount: '200.0' } },
        image: null,
      },
    ],
  },
  ...over,
});

describe('draftsSearch', () => {
  it('combina la pestaña y el texto sin romper la consulta', () => {
    expect(draftsSearch('all', undefined)).toBeNull();
    expect(draftsSearch('open', ' karine ')).toBe('status:open AND (karine)');
    expect(draftsSearch('completed', 'a"b(c)')).toBe('status:completed AND (a b c)');
  });
});

describe('toDraftListItem', () => {
  it('traduce el borrador con su empresa', () => {
    expect(toDraftListItem(shop, listNode())).toEqual({
      id: '344-1633684586570',
      shop,
      name: '#D9',
      poNumber: null,
      updatedAt: '2026-11-27T14:04:05Z',
      customer: 'Karine Ruby',
      company: 'Snowdevil',
      status: 'OPEN',
      total: { amount: 693.45, currency: 'USD' },
      orderId: null,
    });
  });

  it('enlaza el pedido creado al completarlo', () => {
    const item = toDraftListItem(shop, listNode({ status: 'COMPLETED', order: { legacyResourceId: '19095643881546' }, purchasingEntity: {}, customer: null }));
    expect(item.orderId).toBe('344-19095643881546');
    expect(item.company).toBeNull();
    expect(item.customer).toBeNull();
  });
});

describe('toDraftDetail', () => {
  const ref = { ...shop, currency: 'USD', domain: 'yisus-store.myshopify.com' };

  it('arma lo que necesita el editor', () => {
    const d = toDraftDetail(ref, detail());
    expect(d.adminUrl).toBe('https://admin.shopify.com/store/yisus-store/draft_orders/1633684586570');
    expect(d.company).toBe('Snowdevil');
    // La dirección del borrador, no la predeterminada del cliente.
    expect(d.customer?.address).toEqual(['Almacén 9', 'Toronto']);
    expect(d.lines).toEqual([
      {
        kind: 'variant',
        variantId: 'gid://shopify/ProductVariant/1',
        productTitle: 'The Complete Snowboard',
        variantTitle: 'Sunset',
        sku: null,
        price: 699.95,
        available: 10,
        image: 'https://cdn/x.jpg',
        quantity: 2,
        priceOverride: 600,
        discount: { type: 'PERCENTAGE', value: 10, reason: 'Promo' },
      },
      { kind: 'custom', title: 'Custom Snowboard', price: 200, quantity: 1, taxable: false, requiresShipping: true, weight: null, discount: null },
    ]);
    expect(d.discount).toEqual({ type: 'FIXED_AMOUNT', value: 5, reason: 'Fidelidad' });
    expect(d.shipping).toEqual({ title: 'Express', price: 12 });
    expect(d.note).toBe('');
    expect(d.currency).toBeNull();
  });

  it('moneda distinta a la de la tienda y producto de una sola variante', () => {
    const base = detail();
    const line = { ...base.lineItems.nodes[0]!, variant: { ...base.lineItems.nodes[0]!.variant!, product: { title: 'Wax', hasOnlyDefaultVariant: true } } };
    const d = toDraftDetail(ref, detail({ presentmentCurrencyCode: 'PEN', lineItems: { nodes: [line] } }));
    expect(d.currency).toBe('PEN');
    expect(d.lines[0]).toMatchObject({ productTitle: 'Wax', variantTitle: null });
  });
});

describe('toDraftInput al guardar un borrador', () => {
  const draft = orderDraftSchema.parse({
    lineItems: [{ kind: 'variant', variantId: 'gid://shopify/ProductVariant/1', quantity: 2, priceOverride: 600, discount: { type: 'PERCENTAGE', value: 10, reason: 'Promo' } }],
    customerId: 'gid://shopify/Customer/7',
  });

  it('no toca el cliente si no cambió y borra lo que se quitó', () => {
    expect(toDraftInput(draft, 'USD', { customerChanged: false })).toEqual({
      lineItems: [
        {
          variantId: 'gid://shopify/ProductVariant/1',
          quantity: 2,
          priceOverride: { amount: '600.00', currencyCode: 'USD' },
          appliedDiscount: { valueType: 'PERCENTAGE', value: 10, title: 'Promo', description: 'Promo' },
        },
      ],
      note: '',
      tags: [],
      appliedDiscount: null,
      shippingLine: null,
      presentmentCurrencyCode: 'USD',
    });
  });

  it('cambia o quita el cliente', () => {
    expect(toDraftInput(draft, 'USD', { customerChanged: true })).toMatchObject({ purchasingEntity: { customerId: 'gid://shopify/Customer/7' }, useCustomerDefaultAddress: true });
    expect(toDraftInput({ ...draft, customerId: null }, 'USD', { customerChanged: true })).toMatchObject({ purchasingEntity: null });
  });
});

describe('toDraftsCsv', () => {
  it('estado en español y sin fórmulas', () => {
    const csv = toDraftsCsv([toDraftListItem(shop, listNode({ poNumber: '=1+1' }))], { OPEN: 'Abierto' });
    expect(csv.split('\r\n')[1]).toBe('"#D9","\'=1+1","2026-11-27T14:04:05Z","Karine Ruby","Snowdevil","Abierto","693.45","USD","Yisus Store"');
  });
});
