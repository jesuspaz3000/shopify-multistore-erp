import type { DiscountPurchaseType } from '@erp/contracts';
import { combinesText, ELIGIBILITY_LABELS } from './discount-labels';
import type { DiscountDraft, ItemsDraft } from './discount-form-state';

const PURCHASE_TEXT: Record<DiscountPurchaseType, string> = {
  ONE_TIME: 'Se aplica a compras únicas',
  SUBSCRIPTION: 'Se aplica a suscripciones',
  BOTH: 'Se aplica a compras únicas y suscripciones',
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function moneyText(amount: number, currency: string): string {
  return new Intl.NumberFormat('es', { style: 'currency', currency, currencyDisplay: 'symbol' }).format(amount);
}

const n = (s: string) => Number(s.replace(',', '.'));
const valid = (s: string) => s.trim() !== '' && Number.isFinite(n(s)) && n(s) > 0;

function itemsText(i: ItemsDraft): string | null {
  if (i.target === 'PRODUCTS') return i.products.length ? plural(i.products.length, 'producto', 'productos') : null;
  return i.collections.length ? plural(i.collections.length, 'colección', 'colecciones') : null;
}

function valueText(d: DiscountDraft, currency: string): string | null {
  if (!valid(d.value)) return null;
  return d.valueKind === 'PERCENTAGE' ? `${n(d.value)} %` : moneyText(n(d.value), currency);
}

const dateFmt = (date: string) => {
  const [y, m, day] = date.split('-').map(Number);
  return new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(y!, m! - 1, day!))).replace('.', '');
};

/** Lista "Detalles" del panel derecho, como en Shopify (se actualiza mientras se edita). */
export function discountDetails(d: DiscountDraft, currency: string, today: string): string[] {
  const out: string[] = [ELIGIBILITY_LABELS[d.eligibility]];
  if (d.eligibility === 'SEGMENTS' && d.segments.length) out[0] = `Para ${plural(d.segments.length, 'segmento', 'segmentos')}`;
  if (d.eligibility === 'CUSTOMERS' && d.customers.length) out[0] = `Para ${plural(d.customers.length, 'cliente', 'clientes')}`;

  const value = valueText(d, currency);
  if (d.type === 'PRODUCT') {
    const items = itemsText(d.items);
    if (value) out.push(`${value} de descuento${items ? ` en ${items}` : ''}`);
  } else if (d.type === 'ORDER') {
    if (value) out.push(`${value} de descuento en todo el pedido`);
  } else if (d.type === 'BXGY') {
    const buys = valid(d.buys) ? (d.buysKind === 'QUANTITY' ? `Compra ${plural(n(d.buys), 'artículo', 'artículos')}` : `Gasta ${moneyText(n(d.buys), currency)}`) : null;
    const getsValue =
      d.getsKind === 'FREE' ? 'gratis' : valid(d.getsValue) ? `con ${d.getsKind === 'PERCENTAGE' ? `${n(d.getsValue)} %` : moneyText(n(d.getsValue), currency)} de descuento` : null;
    const gets = valid(d.getsQuantity) ? `Obtén ${plural(n(d.getsQuantity), 'artículo', 'artículos')}${getsValue ? ` ${getsValue}` : ''}` : null;
    if (buys) out.push(buys);
    if (gets) out.push(gets);
    if (d.usesPerOrderEnabled && valid(d.usesPerOrder)) out.push(`${plural(n(d.usesPerOrder), 'uso', 'usos')} por pedido`);
  } else {
    out.push(d.allCountries ? 'Para todos los países' : d.countries.length ? `Para ${plural(d.countries.length, 'país', 'países')}` : 'Elige los países');
    if (d.maxShippingEnabled && valid(d.maxShipping)) out.push(`Se aplica a tarifas de envío de hasta ${moneyText(n(d.maxShipping), currency)}`);
  }

  if (d.type !== 'ORDER') out.push(PURCHASE_TEXT[d.purchaseType]);

  if (d.type !== 'BXGY') {
    if (d.minimumKind === 'NONE') out.push('Sin requisito de compra mínima');
    else if (valid(d.minimum)) out.push(d.minimumKind === 'SUBTOTAL' ? `Compra mínima de ${moneyText(n(d.minimum), currency)}` : `Cantidad mínima de ${plural(n(d.minimum), 'artículo', 'artículos')}`);
  }

  if (d.method === 'CODE') {
    const limits = [d.usageLimitEnabled && valid(d.usageLimit) ? `Límite de ${plural(n(d.usageLimit), 'uso', 'usos')} en total` : null, d.oncePerCustomer ? 'Un uso por cliente' : null].filter(Boolean);
    out.push(limits.length ? limits.join(', ') : 'Sin límites de uso');
  }

  const c = d.combinesWith;
  out.push(c.product || c.order || c.shipping ? combinesText(c).replace('Este descuento se puede combinar', 'Se combina') : 'No se puede combinar con otros descuentos');

  const from = d.startDate === today ? 'hoy' : d.startDate ? `el ${dateFmt(d.startDate)}` : '';
  const until = d.endEnabled && d.endDate ? ` hasta el ${dateFmt(d.endDate)}` : '';
  if (from) out.push(`Activo desde ${from}${until}`);
  return out;
}
