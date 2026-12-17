// Contratos (esquemas y tipos) del dominio marketing: Crecimiento (atribución de marketing con ShopifyQL).
import { z } from 'zod';

// ---------- Periodos y modelos de atribución ----------

/** Periodos como en Shopify ("Últimos 30 días"...). */
export const GROWTH_RANGES = ['today', 'yesterday', '7d', '30d', '90d', '365d'] as const;
export type GrowthRange = (typeof GROWTH_RANGES)[number];

export const GROWTH_RANGE_LABELS: Record<GrowthRange, string> = {
  today: 'Hoy',
  yesterday: 'Ayer',
  '7d': 'Últimos 7 días',
  '30d': 'Últimos 30 días',
  '90d': 'Últimos 90 días',
  '365d': 'Últimos 365 días',
};

/** El periodo en ShopifyQL (SINCE ... UNTIL ...) y si la serie va por hora o por día. */
export function growthRangeQuery(range: GrowthRange): { since: string; until: string; granularity: 'hour' | 'day' } {
  if (range === 'today') return { since: 'today', until: 'today', granularity: 'hour' };
  if (range === 'yesterday') return { since: 'yesterday', until: 'yesterday', granularity: 'hour' };
  return { since: `-${range}`, until: 'today', granularity: 'day' };
}

/** Modelos de atribución del conjunto campaign_sales de ShopifyQL. */
export const ATTRIBUTION_MODELS = ['last_non_direct_click', 'last_click', 'first_click', 'linear'] as const;
export type AttributionModel = (typeof ATTRIBUTION_MODELS)[number];

export const ATTRIBUTION_MODEL_LABELS: Record<AttributionModel, { label: string; help: string }> = {
  last_non_direct_click: {
    label: 'Último clic no directo',
    help: 'Todo el crédito para el último canal de marketing antes de la compra, sin contar las visitas directas.',
  },
  last_click: { label: 'Último clic', help: 'Todo el crédito para la última visita antes de la compra, aunque sea directa.' },
  first_click: { label: 'Primer clic', help: 'Todo el crédito para la primera visita que trajo al cliente.' },
  linear: { label: 'Lineal', help: 'El crédito se reparte por igual entre todas las visitas antes de la compra.' },
};

export const growthQuerySchema = z.object({
  /** Handle de la tienda; vacío = todas las conectadas. */
  shop: z.string().trim().min(1).max(63).optional(),
  range: z.enum(GROWTH_RANGES).catch('30d').default('30d'),
  model: z.enum(ATTRIBUTION_MODELS).catch('last_non_direct_click').default('last_non_direct_click'),
});
export type GrowthQuery = z.output<typeof growthQuerySchema>;

// ---------- Etiquetas ----------

/** traffic_type de ShopifyQL: direct, paid, organic, unknown. */
const TRAFFIC_LABELS: Record<string, string> = { direct: 'Directo', paid: 'Pagado', organic: 'Orgánico', unknown: 'Desconocido' };

/** referring_channel / referring_medium de ShopifyQL. */
const CHANNEL_LABELS: Record<string, string> = {
  direct: 'Directo',
  search: 'Búsqueda',
  social: 'Redes sociales',
  email: 'Correo electrónico',
  sms: 'SMS',
  display: 'Display',
  affiliate: 'Afiliados',
  messaging: 'Mensajería',
  agentic: 'Asistentes de IA',
  'shop app': 'Shop app',
  shop_app: 'Shop app',
  referral: 'Referencias',
  unknown: 'Desconocido',
};

const capitalize = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

export function trafficTypeLabel(type: string): string {
  return TRAFFIC_LABELS[type.toLowerCase()] ?? capitalize(type);
}

export function channelLabel(channel: string): string {
  return CHANNEL_LABELS[channel.toLowerCase()] ?? capitalize(channel);
}

// ---------- Respuesta ----------

export type GrowthShopRef = { id: number; name: string };

export type GrowthPoint = {
  /** Día (YYYY-MM-DD) u hora (ISO en UTC) del periodo actual. */
  at: string;
  /** El mismo punto del periodo anterior. */
  previousAt: string | null;
  sales: number;
  previousSales: number;
  orders: number;
};

export type GrowthTraffic = { type: string; sessions: number; previousSessions: number; sales: number; orders: number };
export type GrowthChannel = { channel: string; sessions: number; sales: number; orders: number };

export type GrowthOverview = {
  range: GrowthRange;
  model: AttributionModel;
  granularity: 'hour' | 'day';
  /** Moneda de las ventas (la de las tiendas incluidas); null si no hay ninguna. */
  currency: string | null;
  /** Zona horaria de la tienda (para mostrar las horas); null con varias tiendas de zonas distintas. */
  timezone: string | null;
  shops: {
    included: GrowthShopRef[];
    /** Conectadas pero sin el permiso read_reports. */
    missingScope: GrowthShopRef[];
    /** Con otra moneda: no se suman (con "Todas las tiendas"). */
    otherCurrency: GrowthShopRef[];
    /** Shopify respondió con error. */
    failed: (GrowthShopRef & { message: string })[];
  };
  sales: { total: number; previousTotal: number; orders: number; previousOrders: number; series: GrowthPoint[] };
  sessions: { total: number; previousTotal: number };
  traffic: GrowthTraffic[];
  channels: GrowthChannel[];
};
export * from './discounts.js';
