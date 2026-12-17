// Descuentos en la Admin API de Shopify (requieren read_discounts / write_discounts) y su conversión al formato del ERP.
import type {
  DiscountCombines,
  DiscountDetails,
  DiscountEligibility,
  DiscountEligibilityKind,
  DiscountGetsValue,
  DiscountInputOutput,
  DiscountItems,
  DiscountListItem,
  DiscountMethod,
  DiscountMinimum,
  DiscountProduct,
  DiscountPurchaseType,
  DiscountStatus,
  DiscountType,
  DiscountValue,
} from '@erp/contracts';

// ---------- Consultas ----------

const IMAGE = 'featuredMedia { preview { image { url } } }';
const PRODUCT = `id title ${IMAGE} variantsCount { count }`;

const ITEMS = `
  __typename
  ... on AllDiscountItems { allItems }
  ... on DiscountProducts {
    products(first: 100) { nodes { ${PRODUCT} } }
    productVariants(first: 250) { nodes { id product { ${PRODUCT} } } }
  }
  ... on DiscountCollections { collections(first: 100) { nodes { id title image { url } productsCount { count } } } }`;

const GETS = `customerGets {
  appliesOnOneTimePurchase appliesOnSubscription
  items { ${ITEMS} }
  value {
    __typename
    ... on DiscountPercentage { percentage }
    ... on DiscountAmount { amount { amount } appliesOnEachItem }
    ... on DiscountOnQuantity {
      quantity { quantity }
      effect { __typename ... on DiscountPercentage { percentage } ... on DiscountAmount { amount { amount } } }
    }
  }
}`;

const BUYS = `customerBuys {
  isOneTimePurchase isSubscription
  items { ${ITEMS} }
  value { __typename ... on DiscountPurchaseAmount { amount } ... on DiscountQuantity { quantity } }
}`;

const MINIMUM = `minimumRequirement {
  __typename
  ... on DiscountMinimumQuantity { greaterThanOrEqualToQuantity }
  ... on DiscountMinimumSubtotal { greaterThanOrEqualToSubtotal { amount } }
}`;

const SHIPPING = `destinationSelection { __typename ... on DiscountCountries { countries } ... on DiscountCountryAll { allCountries } }
  maximumShippingPrice { amount } appliesOnOneTimePurchase appliesOnSubscription`;

const CONTEXT_FULL = `context {
  __typename
  ... on DiscountCustomers { customers { id displayName defaultEmailAddress { emailAddress } } }
  ... on DiscountCustomerSegments { segments { id name } }
}`;

const COMMON = 'title status startsAt endsAt createdAt updatedAt asyncUsageCount discountClasses tags combinesWith { productDiscounts orderDiscounts shippingDiscounts }';
const CODE = 'codes(first: 1) { nodes { code } } codesCount { count } usageLimit appliesOncePerCustomer';

/** Lo que necesita el listado (barato: muchos descuentos por página). */
const LIST_FIELDS = `
  __typename
  ... on DiscountCodeBasic { ${COMMON} summary ${CODE} context { __typename } }
  ... on DiscountCodeBxgy { ${COMMON} summary ${CODE} context { __typename } }
  ... on DiscountCodeFreeShipping { ${COMMON} summary ${CODE} context { __typename } }
  ... on DiscountCodeApp { ${COMMON} ${CODE} context { __typename } appDiscountType { title } }
  ... on DiscountAutomaticBasic { ${COMMON} summary context { __typename } }
  ... on DiscountAutomaticBxgy { ${COMMON} summary context { __typename } }
  ... on DiscountAutomaticFreeShipping { ${COMMON} summary context { __typename } }
  ... on DiscountAutomaticApp { ${COMMON} context { __typename } appDiscountType { title } }`;

const DETAIL_FIELDS = `
  __typename
  ... on DiscountCodeBasic { ${COMMON} summary ${CODE} ${CONTEXT_FULL} totalSales { amount currencyCode } ${MINIMUM} ${GETS} }
  ... on DiscountCodeBxgy { ${COMMON} summary ${CODE} ${CONTEXT_FULL} totalSales { amount currencyCode } ${BUYS} ${GETS} usesPerOrderLimit }
  ... on DiscountCodeFreeShipping { ${COMMON} summary ${CODE} ${CONTEXT_FULL} totalSales { amount currencyCode } ${MINIMUM} ${SHIPPING} }
  ... on DiscountCodeApp { ${COMMON} ${CODE} ${CONTEXT_FULL} totalSales { amount currencyCode } appDiscountType { title } }
  ... on DiscountAutomaticBasic { ${COMMON} summary ${CONTEXT_FULL} ${MINIMUM} ${GETS} }
  ... on DiscountAutomaticBxgy { ${COMMON} summary ${CONTEXT_FULL} ${BUYS} ${GETS} usesPerOrderLimit }
  ... on DiscountAutomaticFreeShipping { ${COMMON} summary ${CONTEXT_FULL} totalSales { amount currencyCode } ${MINIMUM} ${SHIPPING} }
  ... on DiscountAutomaticApp { ${COMMON} ${CONTEXT_FULL} appDiscountType { title } }`;

/** 100 por página: con 250 la consulta supera el costo máximo de Shopify. */
export const DISCOUNTS_QUERY = /* GraphQL */ `
  query DiscountsList($after: String) {
    discountNodes(first: 100, after: $after, sortKey: CREATED_AT, reverse: true) {
      pageInfo { hasNextPage endCursor }
      nodes { id discount { ${LIST_FIELDS} } }
    }
  }
`;

export const DISCOUNT_QUERY = /* GraphQL */ `
  query DiscountDetail($id: ID!) {
    discountNode(id: $id) { id discount { ${DETAIL_FIELDS} } }
  }
`;

type Mutation = { create: string; update: string; arg: string; input: string };
const MUTATIONS: Record<DiscountMethod, Record<'BASIC' | 'BXGY' | 'SHIPPING', Mutation>> = {
  CODE: {
    BASIC: { create: 'discountCodeBasicCreate', update: 'discountCodeBasicUpdate', arg: 'basicCodeDiscount', input: 'DiscountCodeBasicInput' },
    BXGY: { create: 'discountCodeBxgyCreate', update: 'discountCodeBxgyUpdate', arg: 'bxgyCodeDiscount', input: 'DiscountCodeBxgyInput' },
    SHIPPING: {
      create: 'discountCodeFreeShippingCreate',
      update: 'discountCodeFreeShippingUpdate',
      arg: 'freeShippingCodeDiscount',
      input: 'DiscountCodeFreeShippingInput',
    },
  },
  AUTOMATIC: {
    BASIC: { create: 'discountAutomaticBasicCreate', update: 'discountAutomaticBasicUpdate', arg: 'automaticBasicDiscount', input: 'DiscountAutomaticBasicInput' },
    BXGY: { create: 'discountAutomaticBxgyCreate', update: 'discountAutomaticBxgyUpdate', arg: 'automaticBxgyDiscount', input: 'DiscountAutomaticBxgyInput' },
    SHIPPING: {
      create: 'discountAutomaticFreeShippingCreate',
      update: 'discountAutomaticFreeShippingUpdate',
      arg: 'freeShippingAutomaticDiscount',
      input: 'DiscountAutomaticFreeShippingInput',
    },
  },
};

const mutationFor = (method: DiscountMethod, type: Exclude<DiscountType, 'APP'>) =>
  MUTATIONS[method][type === 'BXGY' ? 'BXGY' : type === 'SHIPPING' ? 'SHIPPING' : 'BASIC'];

const nodeField = (method: DiscountMethod) => (method === 'CODE' ? 'codeDiscountNode' : 'automaticDiscountNode');

/** Crear: devuelve { result: { node { id }, userErrors } }. */
export function createMutation(method: DiscountMethod, type: Exclude<DiscountType, 'APP'>): string {
  const m = mutationFor(method, type);
  return `mutation DiscountCreate($input: ${m.input}!) {
    result: ${m.create}(${m.arg}: $input) { node: ${nodeField(method)} { id } userErrors { field message } }
  }`;
}

export function updateMutation(method: DiscountMethod, type: Exclude<DiscountType, 'APP'>): string {
  const m = mutationFor(method, type);
  return `mutation DiscountUpdate($id: ID!, $input: ${m.input}!) {
    result: ${m.update}(id: $id, ${m.arg}: $input) { node: ${nodeField(method)} { id } userErrors { field message } }
  }`;
}

export type DiscountBulkAction = 'ACTIVATE' | 'DEACTIVATE' | 'DELETE';

/** Activar, desactivar o eliminar uno: devuelve { result: { userErrors } }. */
export function actionMutation(method: DiscountMethod, action: DiscountBulkAction): string {
  const prefix = method === 'CODE' ? 'discountCode' : 'discountAutomatic';
  const name = { ACTIVATE: 'Activate', DEACTIVATE: 'Deactivate', DELETE: 'Delete' }[action];
  return `mutation DiscountAction($id: ID!) { result: ${prefix}${name}(id: $id) { userErrors { field message } } }`;
}

// Buscadores para el formulario (los ids son de la tienda).
export const LOOKUP_QUERIES = {
  products: `query DiscountLookupProducts($q: String) {
    products(first: 25, query: $q, sortKey: TITLE) { nodes { ${PRODUCT} variants(first: 100) { nodes { id title } } } }
  }`,
  collections: `query DiscountLookupCollections($q: String) {
    collections(first: 25, query: $q, sortKey: TITLE) { nodes { id title image { url } productsCount { count } } }
  }`,
  customers: `query DiscountLookupCustomers($q: String) {
    customers(first: 25, query: $q) { nodes { id displayName defaultEmailAddress { emailAddress } } }
  }`,
  segments: `query DiscountLookupSegments($q: String) {
    segments(first: 25, query: $q) { nodes { id name } }
  }`,
} as const;

// ---------- Tipos de las respuestas ----------

type Img = { preview: { image: { url: string } | null } | null } | null;
export type ShopifyProduct = { id: string; title: string; featuredMedia: Img; variantsCount: { count: number } | null };
type Items =
  | { __typename: 'AllDiscountItems'; allItems: boolean }
  | { __typename: 'DiscountProducts'; products: { nodes: ShopifyProduct[] }; productVariants: { nodes: { id: string; product: ShopifyProduct }[] } }
  | {
      __typename: 'DiscountCollections';
      collections: { nodes: { id: string; title: string; image: { url: string } | null; productsCount: { count: number } | null }[] };
    };
type Effect = { __typename: 'DiscountPercentage'; percentage: number } | { __typename: 'DiscountAmount'; amount: { amount: string } };
type GetsValue =
  | { __typename: 'DiscountPercentage'; percentage: number }
  | { __typename: 'DiscountAmount'; amount: { amount: string }; appliesOnEachItem: boolean }
  | { __typename: 'DiscountOnQuantity'; quantity: { quantity: string }; effect: Effect };
type Gets = { appliesOnOneTimePurchase: boolean; appliesOnSubscription: boolean; items: Items; value: GetsValue };
type Buys = {
  isOneTimePurchase: boolean;
  isSubscription: boolean;
  items: Items;
  value: { __typename: 'DiscountPurchaseAmount'; amount: string } | { __typename: 'DiscountQuantity'; quantity: string };
};
type Minimum =
  | { __typename: 'DiscountMinimumQuantity'; greaterThanOrEqualToQuantity: string }
  | { __typename: 'DiscountMinimumSubtotal'; greaterThanOrEqualToSubtotal: { amount: string } }
  | null;
type Context =
  | { __typename: 'DiscountBuyerSelectionAll' }
  | { __typename: 'DiscountCustomers'; customers?: { id: string; displayName: string; defaultEmailAddress: { emailAddress: string } | null }[] }
  | { __typename: 'DiscountCustomerSegments'; segments?: { id: string; name: string }[] }
  | { __typename: 'DiscountMarkets' | 'DiscountContextUnknown' };

/** Unión de todos los campos que pueden venir (cada tipo trae los suyos). */
export type ShopifyDiscount = {
  __typename: string;
  title: string;
  status: DiscountStatus;
  summary?: string;
  startsAt: string;
  endsAt: string | null;
  createdAt: string;
  updatedAt: string;
  asyncUsageCount: number;
  discountClasses: ('PRODUCT' | 'ORDER' | 'SHIPPING')[];
  tags: string[];
  combinesWith: { productDiscounts: boolean; orderDiscounts: boolean; shippingDiscounts: boolean };
  context: Context;
  codes?: { nodes: { code: string }[] };
  codesCount?: { count: number } | null;
  usageLimit?: number | null;
  appliesOncePerCustomer?: boolean;
  totalSales?: { amount: string; currencyCode: string } | null;
  appDiscountType?: { title: string };
  minimumRequirement?: Minimum;
  customerGets?: Gets;
  customerBuys?: Buys;
  usesPerOrderLimit?: number | string | null;
  destinationSelection?: { __typename: 'DiscountCountries'; countries: string[] } | { __typename: 'DiscountCountryAll'; allCountries: boolean };
  maximumShippingPrice?: { amount: string } | null;
  appliesOnOneTimePurchase?: boolean;
  appliesOnSubscription?: boolean;
};
export type ShopifyDiscountNode = { id: string; discount: ShopifyDiscount };
export type DiscountUserErrors = { field: string[] | null; message: string }[];

// ---------- Ids ----------

/** gid://shopify/DiscountCodeNode/123 de la tienda 7 → "7-c123". */
export function toErpId(shopId: number, node: ShopifyDiscountNode): string {
  return `${shopId}-${methodOf(node.discount) === 'CODE' ? 'c' : 'a'}${node.id.split('/').pop()}`;
}

export function toShopifyGid(kind: 'c' | 'a', number: string): string {
  return `gid://shopify/${kind === 'c' ? 'DiscountCodeNode' : 'DiscountAutomaticNode'}/${number}`;
}

// ---------- De Shopify al ERP ----------

export const methodOf = (d: ShopifyDiscount): DiscountMethod => (d.__typename.startsWith('DiscountCode') ? 'CODE' : 'AUTOMATIC');

export function typeOf(d: ShopifyDiscount): DiscountType {
  if (d.__typename.endsWith('App')) return 'APP';
  if (d.__typename.endsWith('Bxgy')) return 'BXGY';
  if (d.__typename.endsWith('FreeShipping')) return 'SHIPPING';
  return d.discountClasses.includes('ORDER') ? 'ORDER' : 'PRODUCT';
}

const num = (v: string | number | null | undefined) => (v == null ? 0 : Number(v));
/** Shopify guarda el porcentaje como 0,1 = 10 %. */
const pct = (v: number) => Math.round(v * 100_000) / 1000;

function eligibilityKind(c: Context): DiscountEligibilityKind {
  if (c.__typename === 'DiscountBuyerSelectionAll') return 'ALL';
  if (c.__typename === 'DiscountCustomers') return 'CUSTOMERS';
  if (c.__typename === 'DiscountCustomerSegments') return 'SEGMENTS';
  return 'OTHER';
}

const combines = (d: ShopifyDiscount): DiscountCombines => ({
  product: d.combinesWith.productDiscounts,
  order: d.combinesWith.orderDiscounts,
  shipping: d.combinesWith.shippingDiscounts,
});

const titleOf = (d: ShopifyDiscount) => (methodOf(d) === 'CODE' ? (d.codes?.nodes[0]?.code ?? d.title) : d.title);

export function toListItem(shop: { id: number; name: string }, node: ShopifyDiscountNode): DiscountListItem {
  const d = node.discount;
  return {
    id: toErpId(shop.id, node),
    shop,
    method: methodOf(d),
    type: typeOf(d),
    status: d.status,
    title: titleOf(d),
    summary: d.summary ?? d.appDiscountType?.title ?? '',
    eligibility: eligibilityKind(d.context),
    combinesWith: combines(d),
    usageCount: d.asyncUsageCount,
    createdAt: d.createdAt,
  };
}

const imageOf = (p: ShopifyProduct) => p.featuredMedia?.preview?.image?.url ?? null;

export function itemsFromShopify(items: Items): DiscountItems {
  if (items.__typename === 'AllDiscountItems') return { kind: 'ALL' };
  if (items.__typename === 'DiscountCollections') {
    return {
      kind: 'COLLECTIONS',
      collections: items.collections.nodes.map((c) => ({ id: c.id, title: c.title, image: c.image?.url ?? null, productsCount: c.productsCount?.count ?? 0 })),
    };
  }
  const products: DiscountProduct[] = items.products.nodes.map((p) => ({
    id: p.id,
    title: p.title,
    image: imageOf(p),
    totalVariants: p.variantsCount?.count ?? 0,
    variantIds: null,
  }));
  // Las variantes sueltas se agrupan por producto ("1 de 5 variantes seleccionadas").
  for (const v of items.productVariants.nodes) {
    const found = products.find((p) => p.id === v.product.id);
    if (found) found.variantIds = [...(found.variantIds ?? []), v.id];
    else
      products.push({
        id: v.product.id,
        title: v.product.title,
        image: imageOf(v.product),
        totalVariants: v.product.variantsCount?.count ?? 0,
        variantIds: [v.id],
      });
  }
  return { kind: 'PRODUCTS', products };
}

function eligibilityFromShopify(c: Context): DiscountEligibility {
  if (c.__typename === 'DiscountBuyerSelectionAll') return { kind: 'ALL' };
  if (c.__typename === 'DiscountCustomers') {
    return {
      kind: 'CUSTOMERS',
      customers: (c.customers ?? []).map((x) => ({ id: x.id, title: x.displayName, subtitle: x.defaultEmailAddress?.emailAddress ?? null })),
    };
  }
  if (c.__typename === 'DiscountCustomerSegments') return { kind: 'SEGMENTS', segments: (c.segments ?? []).map((s) => ({ id: s.id, title: s.name })) };
  return { kind: 'OTHER' };
}

function minimumFromShopify(m: Minimum | undefined): DiscountMinimum {
  if (m?.__typename === 'DiscountMinimumQuantity') return { kind: 'QUANTITY', quantity: num(m.greaterThanOrEqualToQuantity) };
  if (m?.__typename === 'DiscountMinimumSubtotal') return { kind: 'SUBTOTAL', amount: num(m.greaterThanOrEqualToSubtotal.amount) };
  return { kind: 'NONE' };
}

function purchaseType(oneTime: boolean | undefined, subscription: boolean | undefined): DiscountPurchaseType {
  if (oneTime && subscription) return 'BOTH';
  return subscription ? 'SUBSCRIPTION' : 'ONE_TIME';
}

function valueFromShopify(v: GetsValue): DiscountValue {
  if (v.__typename === 'DiscountAmount') return { kind: 'AMOUNT', amount: num(v.amount.amount), oncePerOrder: !v.appliesOnEachItem };
  if (v.__typename === 'DiscountPercentage') return { kind: 'PERCENTAGE', percentage: pct(v.percentage) };
  // Un descuento básico no usa "por cantidad": se muestra el efecto.
  return v.effect.__typename === 'DiscountAmount'
    ? { kind: 'AMOUNT', amount: num(v.effect.amount.amount), oncePerOrder: false }
    : { kind: 'PERCENTAGE', percentage: pct(v.effect.percentage) };
}

function getsValueFromShopify(v: GetsValue): DiscountGetsValue {
  const effect = v.__typename === 'DiscountOnQuantity' ? v.effect : v;
  if (effect.__typename === 'DiscountAmount') return { kind: 'AMOUNT', amount: num(effect.amount.amount) };
  const p = pct(effect.percentage);
  return p >= 100 ? { kind: 'FREE' } : { kind: 'PERCENTAGE', percentage: p };
}

export function detailsFromShopify(d: ShopifyDiscount): DiscountDetails | null {
  const type = typeOf(d);
  if (type === 'APP') return null;
  if (type === 'SHIPPING') {
    const dest = d.destinationSelection;
    return {
      type,
      countries: dest?.__typename === 'DiscountCountries' ? dest.countries : null,
      maxShippingPrice: d.maximumShippingPrice ? num(d.maximumShippingPrice.amount) : null,
      purchaseType: purchaseType(d.appliesOnOneTimePurchase, d.appliesOnSubscription),
      minimum: minimumFromShopify(d.minimumRequirement),
    };
  }
  const gets = d.customerGets!;
  if (type === 'BXGY') {
    const buys = d.customerBuys!;
    const quantity = gets.value.__typename === 'DiscountOnQuantity' ? num(gets.value.quantity.quantity) : 1;
    return {
      type,
      buys: buys.value.__typename === 'DiscountQuantity' ? { kind: 'QUANTITY', quantity: num(buys.value.quantity) } : { kind: 'AMOUNT', amount: num(buys.value.amount) },
      buysItems: itemsFromShopify(buys.items),
      purchaseType: purchaseType(buys.isOneTimePurchase, buys.isSubscription),
      getsQuantity: quantity,
      getsItems: itemsFromShopify(gets.items),
      getsValue: getsValueFromShopify(gets.value),
      usesPerOrderLimit: d.usesPerOrderLimit == null ? null : num(d.usesPerOrderLimit),
    };
  }
  if (type === 'ORDER') return { type, value: valueFromShopify(gets.value), minimum: minimumFromShopify(d.minimumRequirement) };
  return {
    type,
    value: valueFromShopify(gets.value),
    items: itemsFromShopify(gets.items),
    purchaseType: purchaseType(gets.appliesOnOneTimePurchase, gets.appliesOnSubscription),
    minimum: minimumFromShopify(d.minimumRequirement),
  };
}

/** El descuento en el formato del formulario. null = de una app (el ERP no lo edita). */
export function inputFromShopify(d: ShopifyDiscount): DiscountInputOutput | null {
  const details = detailsFromShopify(d);
  if (!details) return null;
  const method = methodOf(d);
  return {
    method,
    code: method === 'CODE' ? (d.codes?.nodes[0]?.code ?? '') : '',
    title: d.title,
    details,
    eligibility: eligibilityFromShopify(d.context),
    combinesWith: combines(d),
    usageLimit: d.usageLimit ?? null,
    oncePerCustomer: d.appliesOncePerCustomer ?? false,
    startsAt: d.startsAt,
    endsAt: d.endsAt,
    tags: d.tags,
  };
}

// ---------- Del ERP a Shopify ----------

const diff = (next: string[], prev: string[]) => ({ add: next.filter((x) => !prev.includes(x)), remove: prev.filter((x) => !next.includes(x)) });
const money = (n: number) => n.toFixed(2);

/** Al editar, Shopify pide qué agregar y qué quitar respecto de lo que ya tiene. */
export function itemsInput(next: DiscountItems, prev: DiscountItems | null): Record<string, unknown> {
  if (next.kind === 'ALL') return { all: true };
  if (next.kind === 'COLLECTIONS') {
    const before = prev?.kind === 'COLLECTIONS' ? prev.collections.map((c) => c.id) : [];
    return { collections: diff(next.collections.map((c) => c.id), before) };
  }
  const before = prev?.kind === 'PRODUCTS' ? prev.products : [];
  const whole = (list: DiscountProduct[]) => list.filter((p) => !p.variantIds).map((p) => p.id);
  const variants = (list: DiscountProduct[]) => list.flatMap((p) => p.variantIds ?? []);
  const products = diff(whole(next.products), whole(before));
  const productVariants = diff(variants(next.products), variants(before));
  return {
    products: {
      productsToAdd: products.add,
      productsToRemove: products.remove,
      productVariantsToAdd: productVariants.add,
      productVariantsToRemove: productVariants.remove,
    },
  };
}

function contextInput(next: DiscountEligibility, prev: DiscountEligibility | null): Record<string, unknown> | undefined {
  if (next.kind === 'OTHER') return undefined; // mercados u otra condición: no se toca
  if (next.kind === 'ALL') return { all: 'ALL' };
  if (next.kind === 'SEGMENTS') {
    const before = prev?.kind === 'SEGMENTS' ? prev.segments.map((s) => s.id) : [];
    return { customerSegments: diff(next.segments.map((s) => s.id), before) };
  }
  const before = prev?.kind === 'CUSTOMERS' ? prev.customers.map((c) => c.id) : [];
  return { customers: diff(next.customers.map((c) => c.id), before) };
}

function minimumInput(m: DiscountMinimum, prev: DiscountMinimum | null): Record<string, unknown> | undefined {
  if (m.kind === 'QUANTITY') return { quantity: { greaterThanOrEqualToQuantity: String(m.quantity) } };
  if (m.kind === 'SUBTOTAL') return { subtotal: { greaterThanOrEqualToSubtotal: money(m.amount) } };
  // Sin requisito: al editar hay que borrar el que tenía.
  return prev && prev.kind !== 'NONE' ? { quantity: { greaterThanOrEqualToQuantity: null }, subtotal: { greaterThanOrEqualToSubtotal: null } } : undefined;
}

const purchaseFlags = (p: DiscountPurchaseType) => ({ oneTime: p !== 'SUBSCRIPTION', subscription: p !== 'ONE_TIME' });

function valueInput(v: DiscountValue, type: 'PRODUCT' | 'ORDER') {
  if (v.kind === 'PERCENTAGE') return { percentage: v.percentage / 100 };
  return { discountAmount: { amount: money(v.amount), appliesOnEachItem: type === 'PRODUCT' && !v.oncePerOrder } };
}

function getsEffect(v: DiscountGetsValue) {
  if (v.kind === 'FREE') return { percentage: 1 };
  if (v.kind === 'PERCENTAGE') return { percentage: v.percentage / 100 };
  return { amount: money(v.amount) };
}

/**
 * El input de la mutación de Shopify (create/update). `prev` es el descuento tal como está en Shopify al editar
 * (para calcular qué productos, colecciones, clientes o países agregar y quitar).
 */
export function toShopifyInput(input: DiscountInputOutput, prev: DiscountInputOutput | null): Record<string, unknown> {
  const d = input.details;
  const prevDetails = prev?.details.type === d.type ? prev.details : null;
  const out: Record<string, unknown> = {
    title: input.method === 'CODE' ? input.code : input.title,
    startsAt: input.startsAt,
    endsAt: input.endsAt,
    combinesWith: { productDiscounts: input.combinesWith.product, orderDiscounts: input.combinesWith.order, shippingDiscounts: input.combinesWith.shipping },
    tags: input.tags,
  };
  const context = contextInput(input.eligibility, prev?.eligibility ?? null);
  if (context) out.context = context;
  if (input.method === 'CODE') {
    out.code = input.code;
    out.usageLimit = input.usageLimit;
    out.appliesOncePerCustomer = input.oncePerCustomer;
  }

  if (d.type === 'PRODUCT' || d.type === 'ORDER') {
    const prevItems = prevDetails?.type === 'PRODUCT' ? prevDetails.items : null;
    const flags = d.type === 'PRODUCT' ? purchaseFlags(d.purchaseType) : null;
    out.customerGets = {
      value: valueInput(d.value, d.type),
      items: d.type === 'PRODUCT' ? itemsInput(d.items, prevItems) : { all: true },
      ...(flags ? { appliesOnOneTimePurchase: flags.oneTime, appliesOnSubscription: flags.subscription } : {}),
    };
    const prevMinimum = prevDetails && 'minimum' in prevDetails ? prevDetails.minimum : null;
    const minimum = minimumInput(d.minimum, prevMinimum);
    if (minimum !== undefined) out.minimumRequirement = minimum;
  } else if (d.type === 'BXGY') {
    const p = prevDetails?.type === 'BXGY' ? prevDetails : null;
    const flags = purchaseFlags(d.purchaseType);
    out.customerBuys = {
      value: d.buys.kind === 'QUANTITY' ? { quantity: String(d.buys.quantity) } : { amount: money(d.buys.amount) },
      items: itemsInput(d.buysItems, p?.buysItems ?? null),
      isOneTimePurchase: flags.oneTime,
      isSubscription: flags.subscription,
    };
    out.customerGets = {
      value: { discountOnQuantity: { quantity: String(d.getsQuantity), effect: getsEffect(d.getsValue) } },
      items: itemsInput(d.getsItems, p?.getsItems ?? null),
    };
    out.usesPerOrderLimit = d.usesPerOrderLimit == null ? null : input.method === 'AUTOMATIC' ? String(d.usesPerOrderLimit) : d.usesPerOrderLimit;
  } else {
    const p = prevDetails?.type === 'SHIPPING' ? prevDetails : null;
    const flags = purchaseFlags(d.purchaseType);
    out.destination = d.countries ? { countries: diff(d.countries, p?.countries ?? []) } : { all: true };
    out.maximumShippingPrice = d.maxShippingPrice == null ? null : money(d.maxShippingPrice);
    out.appliesOnOneTimePurchase = flags.oneTime;
    out.appliesOnSubscription = flags.subscription;
    const minimum = minimumInput(d.minimum, p?.minimum ?? null);
    if (minimum !== undefined) out.minimumRequirement = minimum;
  }
  return out;
}
