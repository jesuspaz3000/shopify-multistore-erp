// Informes y estadísticas (Shopify > Informes y estadísticas): panel de control leído en vivo de Shopify con ShopifyQL.
import { z } from 'zod';
import { GROWTH_RANGES, type GrowthShopRef } from '../marketing/index.js';

/** Mismos periodos que Crecimiento; el panel de Shopify abre en "Hoy". */
export const analyticsQuerySchema = z.object({
  shop: z
    .string()
    .trim()
    .max(100)
    .regex(/^[a-z0-9-]+$/)
    .optional()
    .catch(undefined),
  range: z.enum(GROWTH_RANGES).default('today').catch('today'),
});
export type AnalyticsQuery = z.output<typeof analyticsQuerySchema>;

/** Un punto de una serie y su par del periodo anterior (null si ese día/hora no tiene valor, ej. una tasa sin pedidos). */
export type AnalyticsPoint = { at: string; previousAt: string | null; value: number | null; previousValue: number | null };

/** Un indicador con su valor del periodo, el del periodo anterior y su serie. */
export type AnalyticsMetric = { value: number | null; previous: number | null; series: AnalyticsPoint[] };

/** Una fila de una tarjeta agrupada ("Peru · Arequipa · Camaná"). */
export type AnalyticsRow = { label: string; value: number; previous?: number | null };

export const SALES_BREAKDOWN_KEYS = ['gross_sales', 'discounts', 'sales_reversals', 'net_sales', 'shipping_charges', 'return_fees', 'taxes', 'total_sales'] as const;
export type SalesBreakdownKey = (typeof SALES_BREAKDOWN_KEYS)[number];
export const SALES_BREAKDOWN_LABELS: Record<SalesBreakdownKey, string> = {
  gross_sales: 'Ventas brutas',
  discounts: 'Descuentos',
  sales_reversals: 'Reversiones de ventas',
  net_sales: 'Ventas netas',
  shipping_charges: 'Cargos de envío',
  return_fees: 'Cargos por devolución',
  taxes: 'Impuestos',
  total_sales: 'Ventas totales',
};

export const FUNNEL_STEPS = ['sessions', 'cart', 'checkout', 'completed'] as const;
export type FunnelStep = (typeof FUNNEL_STEPS)[number];
export const FUNNEL_LABELS: Record<FunnelStep, string> = {
  sessions: 'Sesiones',
  cart: 'Añadido al carrito',
  checkout: 'Llegaron al pago',
  completed: 'Completaron el pago',
};

/** Clientes de cada mes (cohorte) y qué parte volvió a comprar en los meses siguientes. */
export type AnalyticsCohort = { month: string; customers: number; retention: number[] };

export type AnalyticsDashboard = {
  range: AnalyticsQuery['range'];
  granularity: 'hour' | 'day';
  currency: string | null;
  timezone: string | null;
  shops: {
    included: GrowthShopRef[];
    missingScope: GrowthShopRef[];
    otherCurrency: GrowthShopRef[];
    failed: (GrowthShopRef & { message: string })[];
  };
  grossSales: AnalyticsMetric;
  /** Fracción (0,25 = 25 %). */
  returningCustomerRate: AnalyticsMetric;
  ordersFulfilled: AnalyticsMetric;
  orders: AnalyticsMetric;
  totalSales: AnalyticsMetric;
  breakdown: { key: SalesBreakdownKey; value: number; previous: number }[];
  averageOrderValue: AnalyticsMetric;
  sessions: AnalyticsMetric;
  /** Fracción de sesiones que completaron el pago. */
  conversionRate: AnalyticsMetric;
  funnel: { step: FunnelStep; count: number; previous: number }[];
  salesByChannel: AnalyticsRow[];
  salesByProduct: AnalyticsRow[];
  sessionsByDevice: AnalyticsRow[];
  sessionsByLocation: AnalyticsRow[];
  salesBySocialReferrer: AnalyticsRow[];
  sessionsByLandingPage: AnalyticsRow[];
  sessionsBySocialSource: AnalyticsRow[];
  salesByReferrer: AnalyticsRow[];
  sessionsByReferrer: AnalyticsRow[];
  /** Por canal: ventas (value) y sesiones, con su tipo de tráfico. */
  marketingChannels: { channel: string; trafficType: string | null; sales: number; sessions: number }[];
  salesByPosLocation: AnalyticsRow[];
  salesByPosStaff: AnalyticsRow[];
  /** Tasa de venta directa (fracción) de los productos que más vendieron de su inventario. */
  sellThrough: AnalyticsRow[];
  /** Los 12 meses anteriores al actual. */
  cohorts: AnalyticsCohort[];
};

/** Resumen de la página de inicio: los indicadores principales y los productos más vendidos del periodo. */
export type AnalyticsSummary = Pick<AnalyticsDashboard, 'range' | 'granularity' | 'currency' | 'timezone' | 'shops' | 'totalSales' | 'orders' | 'sessions' | 'conversionRate'> & {
  topProducts: AnalyticsRow[];
};

/** Nombre en español de los dispositivos y canales que devuelve Shopify. */
export function deviceLabel(device: string): string {
  const map: Record<string, string> = { desktop: 'Escritorio', mobile: 'Móvil', tablet: 'Tableta', 'smart tv': 'Smart TV', other: 'Otro' };
  return map[device.toLowerCase()] ?? device;
}

// ---------- Vista en tiempo real ----------

export const liveQuerySchema = analyticsQuerySchema.pick({ shop: true });
export type LiveQuery = z.output<typeof liveQuerySchema>;

/** Un lugar del globo: ciudad con sus coordenadas y cuántas sesiones o pedidos hay ahí. */
export type LivePoint = { lat: number; lng: number; label: string; count: number };

/** Vista en tiempo real: lo de ahora (últimos minutos) y lo de hoy, en la zona horaria de la tienda. */
export type LiveView = {
  /** Cuándo se leyó de Shopify (ISO). */
  at: string;
  currency: string | null;
  timezone: string | null;
  shops: AnalyticsDashboard['shops'];
  /** Visitantes de la tienda online en los últimos 5 minutos. */
  visitorsNow: number;
  /** Hoy, por hora (sin comparar). */
  totalSales: AnalyticsMetric;
  sessions: AnalyticsMetric;
  orders: AnalyticsMetric;
  /** Comportamiento de clientes en los últimos 10 minutos. */
  behavior: { activeCarts: number; checkingOut: number; purchased: number };
  sessionsByLocation: AnalyticsRow[];
  salesByProduct: AnalyticsRow[];
  /** Clientes que compraron hoy. */
  customers: { new: number; returning: number };
  /** Globo: visitantes de los últimos 5 minutos y pedidos de hoy, por ciudad. */
  visitors: LivePoint[];
  orderPoints: LivePoint[];
};

export * from './reports.js';
export * from './shopifyql.js';
