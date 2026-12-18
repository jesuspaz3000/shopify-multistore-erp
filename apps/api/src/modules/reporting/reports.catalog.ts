// Informes predeterminados (como los de Shopify): nombre, categoría y su consulta ShopifyQL.
// {period} se reemplaza por "SINCE … UNTIL …" del periodo elegido (y COMPARE TO si se pidió); {g} por hour o day.
// Todas las consultas se validaron contra una tienda real (sin errores de ShopifyQL).
import type { ReportCategory, ReportPeriod } from '@erp/contracts';

export type CatalogReport = {
  key: string;
  name: string;
  category: ReportCategory;
  query: string;
  /** range (por defecto): usa {period}; fixed: el periodo va en la consulta; none: datos sin fecha (clientes). */
  period?: ReportPeriod;
  /** Se abre en otra página del ERP. */
  href?: string;
};

const LIMIT = 'LIMIT 1000';

export const REPORTS: CatalogReport[] = [
  // Adquisición
  { key: 'sessions-over-time', category: 'acquisition', name: 'Sesiones a lo largo del tiempo', query: 'FROM sessions SHOW sessions TIMESERIES {g} {period}' },
  {
    key: 'sessions-by-social-source',
    category: 'acquisition',
    name: 'Sesiones por fuente social',
    query: "FROM sessions SHOW sessions GROUP BY referrer_name WHERE referring_medium = 'Social' {period} ORDER BY sessions DESC",
  },
  {
    key: 'sessions-by-referrer',
    category: 'acquisition',
    name: 'Sesiones por referente',
    query: 'FROM sessions SHOW sessions GROUP BY referrer_source, referrer_name {period} ORDER BY sessions DESC',
  },
  {
    key: 'sessions-by-location',
    category: 'acquisition',
    name: 'Sesiones por ubicación',
    query: 'FROM sessions SHOW sessions GROUP BY session_country, session_region, session_city {period} ORDER BY sessions DESC',
  },
  { key: 'visitors-over-time', category: 'acquisition', name: 'Visitantes a lo largo del tiempo', query: 'FROM sessions SHOW online_store_visitors TIMESERIES {g} {period}' },
  {
    key: 'visitors-right-now',
    category: 'acquisition',
    name: 'Visitantes ahora mismo',
    query: 'FROM sessions SHOW online_store_visitors SINCE -5min UNTIL now',
    period: 'fixed',
    href: 'reports/live',
  },

  // Clientes
  {
    key: 'rfm-customer-analysis',
    category: 'customers',
    name: 'Análisis de clientes RFM',
    query:
      'FROM customers SHOW percent_of_customers, new_customer_records, days_since_last_order, total_number_of_orders, total_amount_spent GROUP BY rfm_group ORDER BY percent_of_customers DESC',
    period: 'none',
  },
  {
    key: 'customer-cohort-analysis',
    category: 'customers',
    name: 'Análisis de cohorte de clientes',
    query: 'FROM sales SHOW customers GROUP BY customer_cohort_month, months_since_first_purchase SINCE startOfMonth(-12m) UNTIL endOfMonth(-1m) ORDER BY customer_cohort_month ASC',
    period: 'fixed',
  },
  {
    key: 'one-time-customers',
    category: 'customers',
    name: 'Clientes de una sola compra',
    query: `FROM customers SHOW total_number_of_orders, total_amount_spent GROUP BY customer_name, customer_email, customer_last_order_date WHERE customer_number_of_orders = 1 ORDER BY total_amount_spent DESC ${LIMIT}`,
    period: 'none',
  },
  {
    key: 'returning-customers',
    category: 'customers',
    name: 'Clientes habituales',
    query: `FROM customers SHOW total_number_of_orders, total_amount_spent GROUP BY customer_name, customer_email, customer_last_order_date WHERE customer_number_of_orders > 1 ORDER BY total_amount_spent DESC ${LIMIT}`,
    period: 'none',
  },
  { key: 'new-customers-over-time', category: 'customers', name: 'Clientes nuevos a lo largo del tiempo', query: 'FROM sales SHOW new_customers TIMESERIES {g} {period}' },
  {
    key: 'new-vs-returning-customers',
    category: 'customers',
    name: 'Clientes nuevos vs habituales',
    query: 'FROM sales SHOW customers, new_customers, returning_customers TIMESERIES {g} {period}',
  },
  {
    key: 'customers-by-location',
    category: 'customers',
    name: 'Clientes por ubicación',
    query: 'FROM customers SHOW new_customer_records, total_amount_spent GROUP BY customer_country, customer_region ORDER BY new_customer_records DESC',
    period: 'none',
  },
  {
    key: 'rfm-customer-list',
    category: 'customers',
    name: 'Lista de clientes RFM',
    query: `FROM customers SHOW total_number_of_orders, total_amount_spent, days_since_last_order GROUP BY customer_name, customer_email, rfm_group ORDER BY total_amount_spent DESC ${LIMIT}`,
    period: 'none',
  },
  {
    key: 'predicted-spend-tier',
    category: 'customers',
    name: 'Niveles de gasto previstos',
    query: 'FROM customers SHOW percent_of_customers, total_number_of_orders, total_amount_spent GROUP BY predicted_spend_tier ORDER BY total_amount_spent DESC',
    period: 'none',
  },
  {
    key: 'returning-customer-rate',
    category: 'customers',
    name: 'Tasa de clientes habituales a lo largo del tiempo',
    query: 'FROM sales SHOW returning_customer_rate TIMESERIES {g} {period}',
  },
  {
    key: 'new-customer-sales',
    category: 'customers',
    name: 'Ventas de clientes nuevos a lo largo del tiempo',
    query: "FROM sales SHOW total_sales TIMESERIES {g} WHERE new_or_returning_customer = 'New' {period}",
  },

  // Comportamiento
  {
    key: 'searches-by-query',
    category: 'behavior',
    name: 'Búsquedas por consulta de búsqueda',
    query: `FROM searches SHOW searches GROUP BY search_query {period} ORDER BY searches DESC ${LIMIT}`,
  },
  {
    key: 'searches-without-clicks',
    category: 'behavior',
    name: 'Búsquedas sin clics',
    query: `FROM search_queries SHOW search_queries GROUP BY search_query WHERE search_result_was_clicked = false {period} ORDER BY search_queries DESC ${LIMIT}`,
  },
  {
    key: 'searches-without-results',
    category: 'behavior',
    name: 'Búsquedas sin resultados',
    query: `FROM searches SHOW searches GROUP BY search_query WHERE search_results_were_returned = false {period} ORDER BY searches DESC ${LIMIT}`,
  },
  {
    key: 'customer-behavior',
    category: 'behavior',
    name: 'Comportamiento de clientes',
    query: 'FROM sessions SHOW sessions, sessions_with_cart_additions, sessions_that_reached_checkout, sessions_that_completed_checkout, conversion_rate TIMESERIES {g} {period}',
  },
  {
    key: 'search-conversions-over-time',
    category: 'behavior',
    name: 'Conversiones de búsqueda a lo largo del tiempo',
    query:
      'FROM search_conversions SHOW sessions_with_searches, search_sessions_with_clicks, search_sessions_with_cart_additions, search_sessions_that_completed_checkout, search_conversion_rate TIMESERIES {g} {period}',
  },
  {
    key: 'conversion-rate-breakdown',
    category: 'behavior',
    name: 'Desglose de la tasa de conversión',
    query: 'FROM sessions SHOW sessions, sessions_with_cart_additions, sessions_that_reached_checkout, sessions_that_completed_checkout, conversion_rate {period}',
  },
  { key: 'conversion-rate-over-time', category: 'behavior', name: 'Tasa de conversión a lo largo del tiempo', query: 'FROM sessions SHOW conversion_rate TIMESERIES {g} {period}' },
  {
    key: 'sessions-by-landing-page',
    category: 'behavior',
    name: 'Sesiones por página de destino',
    query: 'FROM sessions SHOW sessions GROUP BY landing_page_type, landing_page_path {period} ORDER BY sessions DESC',
  },
  {
    key: 'sessions-by-device-type',
    category: 'behavior',
    name: 'Sesiones por tipo de dispositivo',
    query: 'FROM sessions SHOW sessions GROUP BY session_device_type {period} ORDER BY sessions DESC',
  },

  // Finanzas
  {
    key: 'finance-summary',
    category: 'finances',
    name: 'Desglose de ventas totales',
    query: 'FROM sales SHOW gross_sales, discounts, sales_reversals, net_sales, shipping_charges, return_fees, taxes, total_sales {period}',
  },
  {
    key: 'total-sales-by-order',
    category: 'finances',
    name: 'Ventas totales por pedido',
    query: `FROM sales SHOW gross_sales, discounts, sales_reversals, net_sales, shipping_charges, taxes, total_sales GROUP BY order_name {period} ORDER BY total_sales DESC ${LIMIT}`,
  },
  {
    key: 'taxes',
    category: 'finances',
    name: 'Impuestos por ubicación de facturación',
    query: 'FROM sales SHOW taxes GROUP BY billing_country, billing_region {period} ORDER BY taxes DESC',
  },
  {
    key: 'net-payments-by-method',
    category: 'finances',
    name: 'Pagos netos por método',
    query: 'FROM payments SHOW net_payments, transactions GROUP BY payment_method {period} ORDER BY net_payments DESC',
  },
  {
    key: 'net-payments-over-time',
    category: 'finances',
    name: 'Pagos netos a lo largo del tiempo',
    query: 'FROM payments SHOW gross_payments, refunded_payments, net_payments TIMESERIES {g} {period}',
  },
  {
    key: 'net-payments-by-gateway',
    category: 'finances',
    name: 'Pagos netos por pasarela',
    query: 'FROM payments SHOW net_payments, transactions GROUP BY payment_gateway {period} ORDER BY net_payments DESC',
  },
  { key: 'payouts-over-time', category: 'finances', name: 'Transferencias a lo largo del tiempo', query: 'FROM payouts SHOW payout_amount TIMESERIES {g} {period}' },

  // Inventario
  {
    key: 'month-end-inventory-snapshot',
    category: 'inventory',
    name: 'Instantánea del inventario a fin de mes',
    query: `FROM inventory SHOW ending_inventory_units, ending_inventory_value, ending_inventory_retail_value GROUP BY product_title, product_variant_title WHERE inventory_is_tracked = true DURING last_month ORDER BY ending_inventory_units DESC ${LIMIT}`,
    period: 'fixed',
  },
  {
    key: 'month-end-inventory-value',
    category: 'inventory',
    name: 'Valor del inventario a fin de mes',
    query: 'FROM inventory SHOW ending_inventory_value, ending_inventory_retail_value WHERE inventory_is_tracked = true TIMESERIES month SINCE startOfMonth(-12m) UNTIL today',
    period: 'fixed',
  },
  {
    key: 'inventory-sold-daily',
    category: 'inventory',
    name: 'Inventario vendido diariamente por producto',
    query: `FROM inventory SHOW inventory_units_sold_per_day, inventory_units_sold GROUP BY product_title, product_variant_title {period} ORDER BY inventory_units_sold DESC ${LIMIT}`,
  },
  {
    key: 'percent-of-inventory-sold',
    category: 'inventory',
    name: 'Productos por porcentaje vendido',
    query: `FROM inventory SHOW percent_of_inventory_sold, inventory_units_sold, ending_inventory_units GROUP BY product_title, product_variant_title {period} ORDER BY percent_of_inventory_sold DESC ${LIMIT}`,
  },
  {
    key: 'abc-product-analysis',
    category: 'inventory',
    name: 'Análisis ABC de productos',
    query: `FROM inventory SHOW ending_inventory_units, ending_inventory_value GROUP BY product_variant_abc_grade, product_title, product_variant_title {period} ORDER BY product_variant_abc_grade ASC ${LIMIT}`,
  },
  {
    key: 'sell-through-rate',
    category: 'inventory',
    name: 'Productos por tasa de ventas directas',
    query: `FROM inventory SHOW sell_through_rate, inventory_units_sold, ending_inventory_units GROUP BY product_title, product_variant_title {period} ORDER BY sell_through_rate DESC ${LIMIT}`,
  },
  {
    key: 'days-of-inventory-remaining',
    category: 'inventory',
    name: 'Inventario restante por producto',
    query: `FROM inventory SHOW days_of_inventory_remaining, inventory_units_sold_per_day, ending_inventory_units GROUP BY product_title, product_variant_title WHERE inventory_is_tracked = true {period} ORDER BY days_of_inventory_remaining ASC ${LIMIT}`,
  },
  {
    key: 'inventory-adjustment-changes',
    category: 'inventory',
    name: 'Cambios en los ajustes de inventario',
    query: 'FROM inventory_adjustment_history SHOW inventory_adjustment_change GROUP BY inventory_change_reason {period}',
  },

  // Pedidos
  { key: 'orders-over-time', category: 'orders', name: 'Pedidos a lo largo del tiempo', query: 'FROM sales SHOW orders, average_order_value TIMESERIES {g} {period}' },
  { key: 'orders-fulfilled-over-time', category: 'orders', name: 'Pedidos preparados a lo largo del tiempo', query: 'FROM fulfillments SHOW orders_fulfilled TIMESERIES {g} {period}' },
  {
    key: 'orders-by-shipping-location',
    category: 'orders',
    name: 'Pedidos por ubicación de envío',
    query: 'FROM sales SHOW orders, shipping_charges GROUP BY shipping_country, shipping_region {period} ORDER BY orders DESC',
  },
  { key: 'items-returned-over-time', category: 'orders', name: 'Artículos devueltos a lo largo del tiempo', query: 'FROM returns SHOW returned_quantity TIMESERIES {g} {period}' },
  {
    key: 'returns-by-product',
    category: 'orders',
    name: 'Devoluciones por producto',
    query: 'FROM sales SHOW quantity_returned, sales_reversals GROUP BY product_title {period} ORDER BY quantity_returned DESC',
  },
  { key: 'items-sold-over-time', category: 'orders', name: 'Artículos vendidos a lo largo del tiempo', query: 'FROM sales SHOW net_items_sold, orders TIMESERIES {g} {period}' },

  // Ventas
  {
    key: 'total-sales-over-time',
    category: 'sales',
    name: 'Ventas totales a lo largo del tiempo',
    query: 'FROM sales SHOW orders, gross_sales, discounts, sales_reversals, net_sales, shipping_charges, taxes, total_sales TIMESERIES {g} {period}',
  },
  {
    key: 'total-sales-by-product',
    category: 'sales',
    name: 'Ventas totales por producto',
    query: `FROM sales SHOW net_items_sold, gross_sales, discounts, net_sales, total_sales GROUP BY product_title {period} ORDER BY total_sales DESC ${LIMIT}`,
  },
  {
    key: 'total-sales-by-variant',
    category: 'sales',
    name: 'Ventas totales por variante de producto',
    query: `FROM sales SHOW net_items_sold, total_sales GROUP BY product_title, product_variant_title, product_variant_sku {period} ORDER BY total_sales DESC ${LIMIT}`,
  },
  {
    key: 'total-sales-by-vendor',
    category: 'sales',
    name: 'Ventas totales por proveedor',
    query: 'FROM sales SHOW net_items_sold, total_sales GROUP BY product_vendor {period} ORDER BY total_sales DESC',
  },
  {
    key: 'total-sales-by-product-type',
    category: 'sales',
    name: 'Ventas totales por tipo de producto',
    query: 'FROM sales SHOW net_items_sold, total_sales GROUP BY product_type {period} ORDER BY total_sales DESC',
  },
  {
    key: 'total-sales-by-referrer',
    category: 'sales',
    name: 'Ventas totales por referente',
    query: 'FROM sales SHOW orders, total_sales GROUP BY order_referrer_source, order_referrer_name {period} ORDER BY total_sales DESC',
  },
  {
    key: 'total-sales-by-billing-location',
    category: 'sales',
    name: 'Ventas totales por ubicación de facturación',
    query: 'FROM sales SHOW orders, total_sales GROUP BY billing_country, billing_region {period} ORDER BY total_sales DESC',
  },
  {
    key: 'total-sales-by-channel',
    category: 'sales',
    name: 'Ventas totales por canal de ventas',
    query: 'FROM sales SHOW orders, gross_sales, net_sales, total_sales GROUP BY sales_channel {period} ORDER BY total_sales DESC',
  },
  {
    key: 'sales-by-customer',
    category: 'sales',
    name: 'Ventas por nombre de cliente',
    query: `FROM sales SHOW orders, total_sales GROUP BY customer_name {period} ORDER BY total_sales DESC ${LIMIT}`,
  },
  {
    key: 'sales-by-discount-code',
    category: 'sales',
    name: 'Ventas por códigos de descuento',
    query: 'FROM sales SHOW orders, discounts, total_sales GROUP BY discount_code {period} ORDER BY total_sales DESC',
  },
  { key: 'average-order-value-over-time', category: 'sales', name: 'Valor medio del pedido a lo largo del tiempo', query: 'FROM sales SHOW average_order_value TIMESERIES {g} {period}' },
  {
    key: 'sales-by-hour-of-day',
    category: 'sales',
    name: 'Ventas por hora del día',
    query: 'FROM sales SHOW orders, total_sales GROUP BY hour_of_day {period} ORDER BY hour_of_day ASC',
  },

  // Punto de venta
  {
    key: 'pos-sales-by-location',
    category: 'retail',
    name: 'Ventas totales por sucursal de POS',
    query: 'FROM sales SHOW orders, total_sales GROUP BY pos_location_name WHERE is_pos_sale = true {period} ORDER BY total_sales DESC',
  },
  {
    key: 'pos-sales-by-staff',
    category: 'retail',
    name: 'Total de ventas del personal de POS',
    query: 'FROM sales SHOW orders, total_sales GROUP BY staff_member_name WHERE is_pos_sale = true {period} ORDER BY total_sales DESC',
  },
  {
    key: 'pos-sales-by-product',
    category: 'retail',
    name: 'Ventas de POS por producto',
    query: `FROM sales SHOW net_items_sold, total_sales GROUP BY product_title WHERE is_pos_sale = true {period} ORDER BY total_sales DESC ${LIMIT}`,
  },

  // Marketing
  {
    key: 'sessions-by-marketing-channel',
    category: 'marketing',
    name: 'Sesiones por canal de marketing',
    query: 'FROM sessions SHOW sessions GROUP BY referring_channel, traffic_type {period} ORDER BY sessions DESC',
  },
  {
    key: 'sales-by-marketing-channel',
    category: 'marketing',
    name: 'Ventas por canal de marketing',
    query: 'FROM sales SHOW orders, total_sales GROUP BY referring_channel {period} ORDER BY total_sales DESC',
  },
];

export const REPORTS_BY_KEY = new Map(REPORTS.map((r) => [r.key, r]));
