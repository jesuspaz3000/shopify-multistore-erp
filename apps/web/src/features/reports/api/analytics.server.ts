import 'server-only';

import type { AnalyticsDashboard, AnalyticsQuery, LiveQuery, LiveView } from '@erp/contracts';
import { getServerHttp } from '@/lib/http/server';

/** Panel de Informes y estadísticas leído de Shopify (ShopifyQL); la API lo guarda unos minutos. */
export async function getAnalytics(tenant: string, query: AnalyticsQuery): Promise<AnalyticsDashboard> {
  const params: Record<string, string> = { range: query.range };
  if (query.shop) params.shop = query.shop;
  return (await getServerHttp()).get<AnalyticsDashboard>(`/tenants/${encodeURIComponent(tenant)}/analytics`, params);
}

/** Vista en tiempo real (primera carga; después la página la pide sola cada medio minuto). */
export async function getLive(tenant: string, query: LiveQuery): Promise<LiveView> {
  return (await getServerHttp()).get<LiveView>(`/tenants/${encodeURIComponent(tenant)}/analytics/live`, query.shop ? { shop: query.shop } : undefined);
}
