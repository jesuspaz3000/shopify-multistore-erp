import { describe, expect, it } from 'vitest';
import { discountInputSchema } from '@erp/contracts';
import { inputFromShopify, itemsFromShopify, type ShopifyDiscount, toErpId, toListItem, toShopifyInput, typeOf } from './discounts.queries.js';

const common = {
  title: 'Buy one, get the second 10 percent off',
  status: 'ACTIVE' as const,
  summary: 'Compra 1 artículo y obtén 1 artículo con 10 % de descuento',
  startsAt: '2026-12-12T00:00:00Z',
  endsAt: '2026-12-27T00:00:00Z',
  createdAt: '2026-11-27T14:04:00Z',
  updatedAt: '2026-11-27T14:04:00Z',
  asyncUsageCount: 0,
  tags: [],
  combinesWith: { productDiscounts: false, orderDiscounts: false, shippingDiscounts: false },
  context: { __typename: 'DiscountBuyerSelectionAll' as const },
};
const board = { id: 'gid://shopify/Product/1', title: 'The Complete Snowboard', featuredMedia: null, variantsCount: { count: 5 } };
const variantOnly = { __typename: 'DiscountProducts' as const, products: { nodes: [] }, productVariants: { nodes: [{ id: 'gid://shopify/ProductVariant/11', product: board }] } };

const bxgy: ShopifyDiscount = {
  ...common,
  __typename: 'DiscountAutomaticBxgy',
  discountClasses: ['PRODUCT'],
  customerBuys: { isOneTimePurchase: true, isSubscription: false, items: variantOnly, value: { __typename: 'DiscountQuantity', quantity: '1' } },
  customerGets: {
    appliesOnOneTimePurchase: true,
    appliesOnSubscription: false,
    items: variantOnly,
    value: { __typename: 'DiscountOnQuantity', quantity: { quantity: '1' }, effect: { __typename: 'DiscountPercentage', percentage: 0.1 } },
  },
  usesPerOrderLimit: '1',
};

const shipping: ShopifyDiscount = {
  ...common,
  __typename: 'DiscountCodeFreeShipping',
  title: 'FREESHIPPING2026',
  discountClasses: ['SHIPPING'],
  codes: { nodes: [{ code: 'FREESHIPPING2026' }] },
  codesCount: { count: 1 },
  usageLimit: null,
  appliesOncePerCustomer: false,
  minimumRequirement: { __typename: 'DiscountMinimumQuantity', greaterThanOrEqualToQuantity: '3' },
  destinationSelection: { __typename: 'DiscountCountryAll', allCountries: true },
  maximumShippingPrice: null,
  appliesOnOneTimePurchase: true,
  appliesOnSubscription: false,
  context: { __typename: 'DiscountCustomerSegments', segments: [{ id: 'gid://shopify/Segment/5', name: 'VIP' }] },
};

describe('descuentos de Shopify', () => {
  it('lee un "Compra X y obtén Y" automático con variantes sueltas', () => {
    expect(typeOf(bxgy)).toBe('BXGY');
    const input = inputFromShopify(bxgy)!;
    expect(input.method).toBe('AUTOMATIC');
    expect(input.details).toEqual({
      type: 'BXGY',
      buys: { kind: 'QUANTITY', quantity: 1 },
      buysItems: { kind: 'PRODUCTS', products: [{ id: board.id, title: board.title, image: null, totalVariants: 5, variantIds: ['gid://shopify/ProductVariant/11'] }] },
      purchaseType: 'ONE_TIME',
      getsQuantity: 1,
      getsItems: expect.objectContaining({ kind: 'PRODUCTS' }),
      getsValue: { kind: 'PERCENTAGE', percentage: 10 },
      usesPerOrderLimit: 1,
    });
    // Lo leído pasa la validación del formulario tal cual.
    expect(discountInputSchema.safeParse(input).success).toBe(true);
  });

  it('id del ERP y fila del listado', () => {
    const node = { id: 'gid://shopify/DiscountCodeNode/987', discount: shipping };
    expect(toErpId(7, node)).toBe('7-c987');
    expect(toListItem({ id: 7, name: 'Yisus' }, node)).toMatchObject({
      id: '7-c987',
      method: 'CODE',
      type: 'SHIPPING',
      title: 'FREESHIPPING2026',
      eligibility: 'SEGMENTS',
    });
  });

  it('al editar envía solo lo que cambió y borra el mínimo que ya no se usa', () => {
    const prev = inputFromShopify(shipping)!;
    expect(prev.details).toMatchObject({ type: 'SHIPPING', countries: null, minimum: { kind: 'QUANTITY', quantity: 3 } });
    const next = {
      ...prev,
      eligibility: { kind: 'SEGMENTS' as const, segments: [{ id: 'gid://shopify/Segment/6' }] },
      details: { ...prev.details, countries: ['PE', 'MX'], minimum: { kind: 'NONE' as const } },
    } as typeof prev;
    const out = toShopifyInput(next, prev);
    expect(out.context).toEqual({ customerSegments: { add: ['gid://shopify/Segment/6'], remove: ['gid://shopify/Segment/5'] } });
    expect(out.destination).toEqual({ countries: { add: ['PE', 'MX'], remove: [] } });
    expect(out.minimumRequirement).toEqual({ quantity: { greaterThanOrEqualToQuantity: null }, subtotal: { greaterThanOrEqualToSubtotal: null } });
    expect(out.code).toBe('FREESHIPPING2026');
  });

  it('crear: porcentaje como fracción, productos completos y variantes por separado', () => {
    const input = discountInputSchema.parse({
      method: 'CODE',
      code: 'VERANO10',
      details: {
        type: 'PRODUCT',
        value: { kind: 'PERCENTAGE', percentage: 15 },
        items: {
          kind: 'PRODUCTS',
          products: [
            { id: 'gid://shopify/Product/1', variantIds: null },
            { id: 'gid://shopify/Product/2', variantIds: ['gid://shopify/ProductVariant/21'] },
          ],
        },
        minimum: { kind: 'SUBTOTAL', amount: 50 },
      },
      eligibility: { kind: 'ALL' },
      combinesWith: { product: false, order: true, shipping: true },
      startsAt: '2026-12-17T20:20:00Z',
      endsAt: null,
    });
    const out = toShopifyInput(input, null);
    expect(out).toMatchObject({
      title: 'VERANO10',
      code: 'VERANO10',
      usageLimit: null,
      context: { all: 'ALL' },
      minimumRequirement: { subtotal: { greaterThanOrEqualToSubtotal: '50.00' } },
      customerGets: {
        value: { percentage: 0.15 },
        appliesOnOneTimePurchase: true,
        appliesOnSubscription: false,
        items: {
          products: {
            productsToAdd: ['gid://shopify/Product/1'],
            productsToRemove: [],
            productVariantsToAdd: ['gid://shopify/ProductVariant/21'],
            productVariantsToRemove: [],
          },
        },
      },
    });
  });

  it('colecciones', () => {
    expect(
      itemsFromShopify({
        __typename: 'DiscountCollections',
        collections: { nodes: [{ id: 'gid://shopify/Collection/3', title: 'Invierno', image: null, productsCount: { count: 4 } }] },
      }),
    ).toEqual({ kind: 'COLLECTIONS', collections: [{ id: 'gid://shopify/Collection/3', title: 'Invierno', image: null, productsCount: 4 }] });
  });

  it('el formulario valida código, fechas y valores', () => {
    const bad = discountInputSchema.safeParse({
      method: 'CODE',
      code: 'CON ESPACIO',
      details: { type: 'ORDER', value: { kind: 'PERCENTAGE', percentage: 120 }, minimum: { kind: 'NONE' } },
      eligibility: { kind: 'ALL' },
      combinesWith: { product: false, order: false, shipping: false },
      startsAt: '2026-12-17T20:00:00Z',
      endsAt: '2026-12-01T00:00:00Z',
    });
    expect(bad.success).toBe(false);
    const paths = bad.error!.issues.map((i) => i.path.join('.'));
    expect(paths).toEqual(expect.arrayContaining(['code', 'endsAt', 'details.value.percentage']));
  });
});
