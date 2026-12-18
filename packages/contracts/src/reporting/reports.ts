// Informes (Shopify > Informes y estadísticas > Informes): los predeterminados de Shopify y las exploraciones
// (consultas ShopifyQL guardadas por el equipo). Se ejecutan en vivo contra una tienda.
import { z } from 'zod';
import { GROWTH_RANGES } from '../marketing/index.js';
import { classifyReportColumn, compareToLabel, type ReportColumnRole } from './shopifyql.js';

export const REPORT_CATEGORIES = ['acquisition', 'customers', 'behavior', 'finances', 'inventory', 'orders', 'sales', 'retail', 'marketing', 'custom'] as const;
export type ReportCategory = (typeof REPORT_CATEGORIES)[number];
export const REPORT_CATEGORY_LABELS: Record<ReportCategory, string> = {
  acquisition: 'Adquisición',
  customers: 'Clientes',
  behavior: 'Comportamiento',
  finances: 'Finanzas',
  inventory: 'Inventario',
  orders: 'Pedidos',
  sales: 'Ventas',
  retail: 'Punto de venta',
  marketing: 'Marketing',
  custom: 'Personalizado',
};

/** Clave de un informe: el de Shopify ("sessions-over-time") o una exploración guardada ("e-12"). */
export const reportKeySchema = z
  .string()
  .trim()
  .max(60)
  .regex(/^[a-z0-9-]+$/);

/** Cómo usa el periodo: elegible ("range"), fijo en la consulta (ej. cohortes de 12 meses) o sin periodo (datos de clientes). */
export type ReportPeriod = 'range' | 'fixed' | 'none';

export type ReportListItem = {
  key: string;
  name: string;
  category: ReportCategory;
  /** "Shopify" o el nombre de quien guardó la exploración. */
  createdBy: string;
  kind: 'shopify' | 'exploration';
  /** Cuándo lo abrió por última vez el usuario. */
  lastViewedAt: string | null;
  pinned: boolean;
  /** Si se abre en otra página (ej. "Visitantes ahora mismo" → Vista en tiempo real). */
  href: string | null;
};

const shopHandle = z
  .string()
  .trim()
  .max(100)
  .regex(/^[a-z0-9-]+$/)
  .optional()
  .catch(undefined);

/** ?shop (si es "Todas las tiendas" se usa la primera conectada), ?range (Shopify abre en "Últimos 30 días") y ?compare (sí, salvo compare=false). */
export const reportRunQuerySchema = z.object({
  shop: shopHandle,
  range: z.enum(GROWTH_RANGES).default('30d').catch('30d'),
  compare: z.stringbool().default(true).catch(true),
});
export type ReportRunQuery = z.output<typeof reportRunQuerySchema>;

export const REPORT_QUERY_MAX = 4000;
const shopifyqlSchema = z
  .string()
  .trim()
  .min(1, 'Escribe una consulta')
  .max(REPORT_QUERY_MAX, `La consulta no puede superar ${REPORT_QUERY_MAX} caracteres`)
  .refine((q) => /^from\s/i.test(q), 'La consulta debe empezar con FROM (ej. FROM sales SHOW total_sales)');

/** Exploración sin guardar: se ejecuta tal cual en la tienda elegida. */
export const reportAdhocRunSchema = z.object({ query: shopifyqlSchema, shop: shopHandle });
export type ReportAdhocRun = z.output<typeof reportAdhocRunSchema>;

export const explorationInputSchema = z.object({
  name: z.string().trim().min(1, 'Ponle un nombre').max(120, 'Máximo 120 caracteres'),
  query: shopifyqlSchema,
});
export type ExplorationInput = z.output<typeof explorationInputSchema>;

/** Una exploración guardada para editarla (aunque su consulta ya no funcione). */
export type ExplorationDetail = { key: string; name: string; query: string; createdBy: string; canEdit: boolean };

export const reportPinSchema = z.object({ pinned: z.boolean() });
export type ReportPinInput = z.output<typeof reportPinSchema>;

/** Tipos de columna de ShopifyQL que son números (llegan como texto y se convierten). */
export const REPORT_NUMERIC_TYPES = ['INTEGER', 'FLOAT', 'MONEY', 'PERCENT', 'DAY_DURATION', 'SECOND_DURATION', 'MILLISECOND_DURATION', 'DECIMAL'] as const;
export const REPORT_TIME_TYPES = ['HOUR_TIMESTAMP', 'DAY_TIMESTAMP', 'WEEK_TIMESTAMP', 'MONTH_TIMESTAMP', 'QUARTER_TIMESTAMP', 'YEAR_TIMESTAMP', 'MINUTE_TIMESTAMP'] as const;

export type ReportColumn = {
  name: string;
  /** En español (o el nombre que da Shopify si no lo conocemos). */
  label: string;
  /** ColumnDataType de Shopify: MONEY, INTEGER, PERCENT, DAY_TIMESTAMP, STRING… */
  type: string;
  /** Dato, comparación, variación, total… (ver ReportColumnRole). */
  role: ReportColumnRole;
  /** La columna a la que pertenece: "sessions" para comparison_sessions__previous_period y sessions__totals. */
  base: string;
};

export type ReportShopRef = { id: number; name: string; handle: string };

export type ReportResult = {
  key: string | null;
  name: string;
  category: ReportCategory;
  kind: 'shopify' | 'exploration';
  createdBy: string;
  pinned: boolean;
  /** La consulta ShopifyQL que se ejecutó (con el periodo ya puesto), con el formato de Shopify. */
  query: string;
  /** La tienda consultada y las demás que se pueden elegir. */
  shop: ReportShopRef;
  shops: ReportShopRef[];
  /** Moneda de los importes: la pedida con WITH CURRENCY o la de la tienda. */
  currency: string;
  /** Moneda de la tienda ("Organización" en el selector). */
  shopCurrency: string;
  timezone: string | null;
  columns: ReportColumn[];
  /** Una fila por resultado, en el orden de las columnas; números ya convertidos. */
  rows: (string | number | boolean | null)[][];
  /** Avisos de Shopify sobre la consulta (no impiden el resultado). */
  warnings: string[];
  ranAt: string;
};

/** Nombres en español de las columnas de ShopifyQL que usan los informes. */
export const REPORT_COLUMN_LABELS: Record<string, string> = {
  hour: 'Hora',
  day: 'Día',
  week: 'Semana',
  month: 'Mes',
  quarter: 'Trimestre',
  year: 'Año',
  hour_of_day: 'Hora del día',
  referring_medium: 'Medio de referencia',
  human_or_bot_session: 'Sesión humana o de bot',
  session_browser_activity: 'Actividad del navegador',
  search_results_were_returned: 'Búsqueda con resultados',
  search_result_was_clicked: 'Resultado con clic',
  is_pos_sale: 'Venta de POS',
  inventory_is_tracked: 'Inventario con seguimiento',
  customer_number_of_orders: 'Número de pedidos del cliente',
  sessions: 'Sesiones',
  online_store_visitors: 'Visitantes de la tienda online',
  referrer_source: 'Fuente del referente',
  referrer_name: 'Referente',
  referring_channel: 'Canal',
  traffic_type: 'Tipo de tráfico',
  session_country: 'País',
  session_region: 'Región',
  session_city: 'Ciudad',
  session_device_type: 'Tipo de dispositivo',
  landing_page_type: 'Tipo de página de destino',
  landing_page_path: 'Ruta de la página de destino',
  sessions_with_cart_additions: 'Sesiones con artículos añadidos al carrito',
  sessions_that_reached_checkout: 'Sesiones que llegaron al pago',
  sessions_that_completed_checkout: 'Sesiones que completaron el pago',
  conversion_rate: 'Tasa de conversión',
  customers: 'Clientes',
  new_customers: 'Clientes nuevos',
  returning_customers: 'Clientes habituales',
  returning_customer_rate: 'Tasa de clientes habituales',
  customer_name: 'Cliente',
  customer_email: 'Correo electrónico',
  customer_country: 'País del cliente',
  customer_region: 'Región del cliente',
  customer_last_order_date: 'Último pedido',
  customer_cohort_month: 'Cohorte',
  months_since_first_purchase: 'Meses desde la primera compra',
  rfm_group: 'Grupo RFM',
  predicted_spend_tier: 'Nivel de gasto previsto',
  percent_of_customers: '% de clientes',
  new_customer_records: 'Clientes',
  total_number_of_orders: 'Pedidos',
  total_amount_spent: 'Importe gastado',
  days_since_last_order: 'Días desde el último pedido',
  search_query: 'Búsqueda',
  searches: 'Búsquedas',
  search_queries: 'Búsquedas',
  sessions_with_searches: 'Sesiones con búsquedas',
  search_sessions_with_clicks: 'Sesiones de búsqueda con clics',
  search_sessions_with_cart_additions: 'Sesiones de búsqueda con artículos añadidos al carrito',
  search_sessions_that_completed_checkout: 'Sesiones de búsqueda que completaron el pago',
  search_conversion_rate: 'Tasa de conversión de búsqueda',
  orders: 'Pedidos',
  gross_sales: 'Ventas brutas',
  discounts: 'Descuentos',
  sales_reversals: 'Reversiones de ventas',
  net_sales: 'Ventas netas',
  shipping_charges: 'Cargos de envío',
  return_fees: 'Cargos por devolución',
  taxes: 'Impuestos',
  total_sales: 'Ventas totales',
  average_order_value: 'Valor medio del pedido',
  net_items_sold: 'Artículos netos vendidos',
  order_name: 'Pedido',
  product_title: 'Producto',
  product_variant_title: 'Variante',
  product_variant_sku: 'SKU',
  product_vendor: 'Proveedor',
  product_type: 'Tipo de producto',
  order_referrer_source: 'Fuente del referente',
  order_referrer_name: 'Referente',
  billing_country: 'País de facturación',
  billing_region: 'Región de facturación',
  shipping_country: 'País de envío',
  shipping_region: 'Región de envío',
  sales_channel: 'Canal de ventas',
  discount_code: 'Código de descuento',
  pos_location_name: 'Sucursal de POS',
  staff_member_name: 'Personal',
  orders_fulfilled: 'Pedidos preparados',
  returned_quantity: 'Cantidad devuelta',
  quantity_returned: 'Cantidad devuelta',
  payment_method: 'Método de pago',
  payment_gateway: 'Pasarela de pago',
  gross_payments: 'Pagos brutos',
  refunded_payments: 'Pagos reembolsados',
  net_payments: 'Pagos netos',
  transactions: 'Transacciones',
  payout_amount: 'Transferido',
  ending_inventory_units: 'Unidades al final',
  ending_inventory_value: 'Valor del inventario (costo)',
  ending_inventory_retail_value: 'Valor del inventario (venta)',
  inventory_units_sold: 'Unidades vendidas',
  inventory_units_sold_per_day: 'Unidades vendidas por día',
  percent_of_inventory_sold: '% del inventario vendido',
  sell_through_rate: 'Tasa de ventas directas',
  days_of_inventory_remaining: 'Días de inventario restantes',
  product_variant_abc_grade: 'Grado ABC',
  inventory_change_reason: 'Motivo del cambio',
  inventory_adjustment_change: 'Cambio de inventario',
};

/** "Ventas totales", "Ventas totales (periodo anterior)", "Ventas totales (año anterior)"… */
export function reportColumnLabel(name: string, fallback: string): { label: string; role: ReportColumnRole; base: string } {
  const { role, base, compareTo } = classifyReportColumn(name);
  const label = REPORT_COLUMN_LABELS[base] ?? fallback.replace(/\s*\([^)]*\)$/, '');
  return { label: compareTo && (role === 'comparison' || role === 'comparison_total') ? `${label} (${compareToLabel(compareTo)})` : label, role, base };
}

/** Valores de algunas dimensiones en español (lo demás se muestra como viene). */
const VALUE_LABELS: Record<string, Record<string, string>> = {
  session_device_type: { desktop: 'Escritorio', mobile: 'Móvil', tablet: 'Tableta', other: 'Otro' },
  referrer_source: { direct: 'Directo', unknown: 'Desconocido', search: 'Búsqueda', social: 'Redes sociales', email: 'Correo electrónico' },
  order_referrer_source: { direct: 'Directo', unknown: 'Desconocido', search: 'Búsqueda', social: 'Redes sociales', email: 'Correo electrónico' },
  predicted_spend_tier: { low: 'Bajo', medium: 'Medio', high: 'Alto' },
  rfm_group: {
    champions: 'Campeones',
    loyal: 'Leales',
    active: 'Activos',
    new: 'Nuevos',
    promising: 'Prometedores',
    'needs attention': 'Necesitan atención',
    'at risk': 'En riesgo',
    'almost lost': 'Casi perdidos',
    'previously loyal': 'Antes leales',
    dormant: 'Inactivos',
    prospects: 'Potenciales',
  },
  new_or_returning_customer: { new: 'Nuevo', returning: 'Habitual' },
};

export function reportValueLabel(column: string, value: string): string {
  const map = VALUE_LABELS[classifyReportColumn(column).base];
  return map?.[value.toLowerCase().replace(/_/g, ' ')] ?? value;
}

/** Métricas y dimensiones de cada conjunto de datos (las de los informes de Shopify, todas probadas en una tienda real). */
export const SHOPIFYQL_DATASETS: Record<string, { label: string; metrics: string[]; dimensions: string[] }> = {
  sales: {
    label: 'Ventas',
    metrics: ['total_sales', 'gross_sales', 'net_sales', 'discounts', 'sales_reversals', 'shipping_charges', 'return_fees', 'taxes', 'orders', 'average_order_value', 'net_items_sold', 'quantity_returned', 'customers', 'new_customers', 'returning_customers', 'returning_customer_rate'],
    dimensions: ['product_title', 'product_variant_title', 'product_variant_sku', 'product_vendor', 'product_type', 'order_name', 'sales_channel', 'discount_code', 'billing_country', 'billing_region', 'shipping_country', 'shipping_region', 'order_referrer_source', 'order_referrer_name', 'referring_channel', 'customer_name', 'new_or_returning_customer', 'customer_cohort_month', 'months_since_first_purchase', 'hour_of_day', 'pos_location_name', 'is_pos_sale', 'staff_member_name'],
  },
  sessions: {
    label: 'Sesiones',
    metrics: ['sessions', 'online_store_visitors', 'sessions_with_cart_additions', 'sessions_that_reached_checkout', 'sessions_that_completed_checkout', 'conversion_rate'],
    dimensions: ['session_device_type', 'session_country', 'session_region', 'session_city', 'referrer_source', 'referrer_name', 'referring_medium', 'referring_channel', 'traffic_type', 'landing_page_type', 'landing_page_path', 'human_or_bot_session', 'session_browser_activity'],
  },
  customers: {
    label: 'Clientes',
    metrics: ['percent_of_customers', 'new_customer_records', 'total_number_of_orders', 'total_amount_spent', 'days_since_last_order'],
    dimensions: ['rfm_group', 'predicted_spend_tier', 'customer_name', 'customer_email', 'customer_country', 'customer_region', 'customer_last_order_date', 'customer_number_of_orders'],
  },
  searches: { label: 'Búsquedas', metrics: ['searches'], dimensions: ['search_query', 'search_results_were_returned'] },
  search_queries: { label: 'Consultas de búsqueda', metrics: ['search_queries'], dimensions: ['search_query', 'search_result_was_clicked'] },
  search_conversions: {
    label: 'Conversiones de búsqueda',
    metrics: ['sessions_with_searches', 'search_sessions_with_clicks', 'search_sessions_with_cart_additions', 'search_sessions_that_completed_checkout', 'search_conversion_rate'],
    dimensions: [],
  },
  payments: { label: 'Pagos', metrics: ['net_payments', 'gross_payments', 'refunded_payments', 'transactions'], dimensions: ['payment_method', 'payment_gateway'] },
  payouts: { label: 'Transferencias', metrics: ['payout_amount'], dimensions: [] },
  inventory: {
    label: 'Inventario',
    metrics: ['ending_inventory_units', 'ending_inventory_value', 'ending_inventory_retail_value', 'inventory_units_sold', 'inventory_units_sold_per_day', 'percent_of_inventory_sold', 'sell_through_rate', 'days_of_inventory_remaining'],
    dimensions: ['product_title', 'product_variant_title', 'product_variant_abc_grade', 'inventory_is_tracked'],
  },
  inventory_adjustment_history: { label: 'Ajustes de inventario', metrics: ['inventory_adjustment_change'], dimensions: ['inventory_change_reason'] },
  fulfillments: { label: 'Preparaciones', metrics: ['orders_fulfilled'], dimensions: [] },
  returns: { label: 'Devoluciones', metrics: ['returned_quantity'], dimensions: [] },
};

/** "Sesiones" para sessions; el nombre tal cual si no lo conocemos. */
export const shopifyqlFieldLabel = (name: string): string => REPORT_COLUMN_LABELS[name] ?? name.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
