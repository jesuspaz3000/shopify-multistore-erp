import {
  type DiscountCollection,
  type DiscountCombines,
  type DiscountCustomer,
  type DiscountEligibilityKind,
  type DiscountInput,
  type DiscountInputOutput,
  discountInputSchema,
  type DiscountMethod,
  type DiscountProduct,
  type DiscountPurchaseType,
  type DiscountSegment,
  type DISCOUNT_TYPES,
} from '@erp/contracts';

export type EditableType = (typeof DISCOUNT_TYPES)[number];
type Target = 'PRODUCTS' | 'COLLECTIONS';

/** Selección de productos o colecciones (se conservan las dos listas al cambiar de una a otra). */
export type ItemsDraft = { target: Target; products: DiscountProduct[]; collections: DiscountCollection[] };

/** Lo que se edita en el formulario: los números como texto (tal como se escriben). */
export type DiscountDraft = {
  method: DiscountMethod;
  type: EditableType;
  code: string;
  title: string;
  valueKind: 'PERCENTAGE' | 'AMOUNT';
  value: string;
  oncePerOrder: boolean;
  items: ItemsDraft;
  purchaseType: DiscountPurchaseType;
  minimumKind: 'NONE' | 'SUBTOTAL' | 'QUANTITY';
  minimum: string;
  buysKind: 'QUANTITY' | 'AMOUNT';
  buys: string;
  buysItems: ItemsDraft;
  getsQuantity: string;
  getsItems: ItemsDraft;
  getsKind: 'PERCENTAGE' | 'AMOUNT' | 'FREE';
  getsValue: string;
  usesPerOrderEnabled: boolean;
  usesPerOrder: string;
  allCountries: boolean;
  countries: string[];
  maxShippingEnabled: boolean;
  maxShipping: string;
  eligibility: DiscountEligibilityKind;
  segments: DiscountSegment[];
  customers: DiscountCustomer[];
  usageLimitEnabled: boolean;
  usageLimit: string;
  oncePerCustomer: boolean;
  combinesWith: DiscountCombines;
  startDate: string;
  startTime: string;
  endEnabled: boolean;
  endDate: string;
  endTime: string;
  tags: string[];
};

// ---------- Fechas en la zona horaria de la tienda ----------

const pad = (n: number) => String(n).padStart(2, '0');

/** Minutos que la zona horaria va por delante de UTC en ese instante. */
function offsetMinutes(ms: number, timeZone: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
      .formatToParts(new Date(ms))
      .map((p) => [p.type, Number(p.value)]),
  ) as Record<string, number>;
  const asUtc = Date.UTC(parts.year!, parts.month! - 1, parts.day!, parts.hour!, parts.minute!, parts.second!);
  return Math.round((asUtc - Math.floor(ms / 1000) * 1000) / 60_000);
}

/** Fecha y hora (AAAA-MM-DD, HH:mm) de un instante en la zona de la tienda. */
export function zonedParts(iso: string, timeZone: string): { date: string; time: string } {
  const ms = Date.parse(iso);
  const local = new Date(ms + offsetMinutes(ms, timeZone) * 60_000);
  return {
    date: `${local.getUTCFullYear()}-${pad(local.getUTCMonth() + 1)}-${pad(local.getUTCDate())}`,
    time: `${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}`,
  };
}

/** El instante (ISO, UTC) de una fecha y hora escritas en la zona de la tienda. null si no son válidas. */
export function zonedToIso(date: string, time: string, timeZone: string): string | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const t = /^(\d{2}):(\d{2})$/.exec(time);
  if (!d || !t) return null;
  const wall = Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3]), Number(t[1]), Number(t[2]));
  // Dos pasadas: el desfase puede cambiar justo en el cambio de horario.
  let ms = wall - offsetMinutes(wall, timeZone) * 60_000;
  ms = wall - offsetMinutes(ms, timeZone) * 60_000;
  return new Date(ms).toISOString();
}

/** "GMT-5" de la zona de la tienda (como en Shopify). */
export function offsetLabel(timeZone: string, at = Date.now()): string {
  const m = offsetMinutes(at, timeZone);
  if (m === 0) return 'GMT';
  const h = Math.floor(Math.abs(m) / 60);
  const min = Math.abs(m) % 60;
  return `GMT${m < 0 ? '-' : '+'}${h}${min ? `:${pad(min)}` : ''}`;
}

// ---------- Borrador ↔ descuento ----------

const emptyItems = (): ItemsDraft => ({ target: 'COLLECTIONS', products: [], collections: [] });

function itemsFrom(i: { kind: 'ALL' } | { kind: 'PRODUCTS'; products: DiscountProduct[] } | { kind: 'COLLECTIONS'; collections: DiscountCollection[] }): ItemsDraft {
  if (i.kind === 'PRODUCTS') return { target: 'PRODUCTS', products: i.products, collections: [] };
  if (i.kind === 'COLLECTIONS') return { target: 'COLLECTIONS', products: [], collections: i.collections };
  return emptyItems();
}

const text = (n: number | null | undefined) => (n == null ? '' : String(n));

/** Un descuento nuevo del tipo elegido: empieza ahora, para todos, sin mínimos ni límites. */
export function newDraft(type: EditableType, timeZone: string, now = Date.now()): DiscountDraft {
  const start = zonedParts(new Date(now).toISOString(), timeZone);
  return {
    method: 'CODE',
    type,
    code: '',
    title: '',
    valueKind: 'PERCENTAGE',
    value: '',
    oncePerOrder: false,
    items: emptyItems(),
    purchaseType: 'ONE_TIME',
    minimumKind: 'NONE',
    minimum: '',
    buysKind: 'QUANTITY',
    buys: '',
    buysItems: emptyItems(),
    getsQuantity: '',
    getsItems: emptyItems(),
    getsKind: 'PERCENTAGE',
    getsValue: '',
    usesPerOrderEnabled: false,
    usesPerOrder: '',
    allCountries: true,
    countries: [],
    maxShippingEnabled: false,
    maxShipping: '',
    eligibility: 'ALL',
    segments: [],
    customers: [],
    usageLimitEnabled: false,
    usageLimit: '',
    oncePerCustomer: false,
    combinesWith: { product: false, order: false, shipping: false },
    startDate: start.date,
    startTime: start.time,
    endEnabled: false,
    endDate: '',
    endTime: '',
    tags: [],
  };
}

export function draftFrom(d: DiscountInputOutput, timeZone: string): DiscountDraft {
  const start = zonedParts(d.startsAt, timeZone);
  const end = d.endsAt ? zonedParts(d.endsAt, timeZone) : { date: '', time: '' };
  const base: DiscountDraft = {
    ...newDraft(d.details.type, timeZone),
    method: d.method,
    code: d.code,
    title: d.title,
    eligibility: d.eligibility.kind,
    segments: d.eligibility.kind === 'SEGMENTS' ? d.eligibility.segments : [],
    customers: d.eligibility.kind === 'CUSTOMERS' ? d.eligibility.customers : [],
    usageLimitEnabled: d.usageLimit != null,
    usageLimit: text(d.usageLimit),
    oncePerCustomer: d.oncePerCustomer,
    combinesWith: d.combinesWith,
    startDate: start.date,
    startTime: start.time,
    endEnabled: !!d.endsAt,
    endDate: end.date,
    endTime: end.time,
    tags: d.tags,
  };
  const x = d.details;
  if (x.type === 'PRODUCT' || x.type === 'ORDER') {
    Object.assign(base, {
      valueKind: x.value.kind,
      value: text(x.value.kind === 'PERCENTAGE' ? x.value.percentage : x.value.amount),
      oncePerOrder: x.value.kind === 'AMOUNT' && x.value.oncePerOrder,
      minimumKind: x.minimum.kind,
      minimum: x.minimum.kind === 'SUBTOTAL' ? text(x.minimum.amount) : x.minimum.kind === 'QUANTITY' ? text(x.minimum.quantity) : '',
    });
    if (x.type === 'PRODUCT') Object.assign(base, { items: itemsFrom(x.items), purchaseType: x.purchaseType });
  } else if (x.type === 'BXGY') {
    Object.assign(base, {
      buysKind: x.buys.kind,
      buys: text(x.buys.kind === 'QUANTITY' ? x.buys.quantity : x.buys.amount),
      buysItems: itemsFrom(x.buysItems),
      purchaseType: x.purchaseType,
      getsQuantity: text(x.getsQuantity),
      getsItems: itemsFrom(x.getsItems),
      getsKind: x.getsValue.kind,
      getsValue: x.getsValue.kind === 'PERCENTAGE' ? text(x.getsValue.percentage) : x.getsValue.kind === 'AMOUNT' ? text(x.getsValue.amount) : '',
      usesPerOrderEnabled: x.usesPerOrderLimit != null,
      usesPerOrder: text(x.usesPerOrderLimit),
    });
  } else {
    Object.assign(base, {
      allCountries: x.countries === null,
      countries: x.countries ?? [],
      maxShippingEnabled: x.maxShippingPrice != null,
      maxShipping: text(x.maxShippingPrice),
      purchaseType: x.purchaseType,
      minimumKind: x.minimum.kind,
      minimum: x.minimum.kind === 'SUBTOTAL' ? text(x.minimum.amount) : x.minimum.kind === 'QUANTITY' ? text(x.minimum.quantity) : '',
    });
  }
  return base;
}

/** Texto a número; vacío o no numérico = NaN (la validación dice "Escribe un monto"). */
const num = (s: string) => (s.trim() === '' ? Number.NaN : Number(s.replace(',', '.')));

const items = (i: ItemsDraft) =>
  i.target === 'PRODUCTS' ? { kind: 'PRODUCTS' as const, products: i.products } : { kind: 'COLLECTIONS' as const, collections: i.collections };

const minimum = (d: DiscountDraft) =>
  d.minimumKind === 'SUBTOTAL'
    ? { kind: 'SUBTOTAL' as const, amount: num(d.minimum) }
    : d.minimumKind === 'QUANTITY'
      ? { kind: 'QUANTITY' as const, quantity: num(d.minimum) }
      : { kind: 'NONE' as const };

function details(d: DiscountDraft): DiscountInput['details'] {
  const value =
    d.valueKind === 'PERCENTAGE'
      ? { kind: 'PERCENTAGE' as const, percentage: num(d.value) }
      : { kind: 'AMOUNT' as const, amount: num(d.value), oncePerOrder: d.type === 'PRODUCT' && d.oncePerOrder };
  switch (d.type) {
    case 'PRODUCT':
      return { type: 'PRODUCT', value, items: items(d.items), purchaseType: d.purchaseType, minimum: minimum(d) };
    case 'ORDER':
      return { type: 'ORDER', value, minimum: minimum(d) };
    case 'BXGY':
      return {
        type: 'BXGY',
        buys: d.buysKind === 'QUANTITY' ? { kind: 'QUANTITY', quantity: num(d.buys) } : { kind: 'AMOUNT', amount: num(d.buys) },
        buysItems: items(d.buysItems),
        purchaseType: d.purchaseType,
        getsQuantity: num(d.getsQuantity),
        getsItems: items(d.getsItems),
        getsValue:
          d.getsKind === 'FREE'
            ? { kind: 'FREE' }
            : d.getsKind === 'PERCENTAGE'
              ? { kind: 'PERCENTAGE', percentage: num(d.getsValue) }
              : { kind: 'AMOUNT', amount: num(d.getsValue) },
        usesPerOrderLimit: d.usesPerOrderEnabled ? num(d.usesPerOrder) : null,
      };
    case 'SHIPPING':
      return {
        type: 'SHIPPING',
        countries: d.allCountries ? null : d.countries,
        maxShippingPrice: d.maxShippingEnabled ? num(d.maxShipping) : null,
        purchaseType: d.purchaseType,
        minimum: minimum(d),
      };
  }
}

const eligibility = (d: DiscountDraft): DiscountInput['eligibility'] =>
  d.eligibility === 'SEGMENTS'
    ? { kind: 'SEGMENTS', segments: d.segments }
    : d.eligibility === 'CUSTOMERS'
      ? { kind: 'CUSTOMERS', customers: d.customers }
      : { kind: d.eligibility };

/** El descuento para la API. Las fechas inválidas quedan como texto vacío (la validación las marca). */
export function toInput(d: DiscountDraft, timeZone: string): DiscountInput {
  return {
    method: d.method,
    code: d.method === 'CODE' ? d.code.trim() : '',
    title: d.method === 'AUTOMATIC' ? d.title.trim() : d.code.trim(),
    details: details(d),
    eligibility: eligibility(d),
    combinesWith: d.combinesWith,
    usageLimit: d.method === 'CODE' && d.usageLimitEnabled ? num(d.usageLimit) : null,
    oncePerCustomer: d.method === 'CODE' && d.oncePerCustomer,
    startsAt: zonedToIso(d.startDate, d.startTime, timeZone) ?? '',
    endsAt: d.endEnabled ? (zonedToIso(d.endDate, d.endTime, timeZone) ?? '') : null,
    tags: d.tags,
  };
}

/** Errores por campo ("details.value.percentage" → mensaje). */
export function validate(d: DiscountDraft, timeZone: string): Record<string, string> {
  const result = discountInputSchema.safeParse(toInput(d, timeZone));
  if (result.success) return {};
  const errors: Record<string, string> = {};
  for (const issue of result.error.issues) errors[issue.path.join('.')] ??= issue.message;
  return errors;
}

/** El primer error cuya ruta empieza por alguno de los prefijos. */
export function errorAt(errors: Record<string, string>, ...prefixes: string[]): string | undefined {
  for (const p of prefixes) {
    const key = Object.keys(errors).find((k) => k === p || k.startsWith(`${p}.`));
    if (key) return errors[key];
  }
  return undefined;
}

/** "Generar código aleatorio": 12 letras y números sin los que se confunden (0/O, 1/I). */
export function randomCode(random = Math.random): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 12 }, () => chars[Math.floor(random() * chars.length)]).join('');
}
