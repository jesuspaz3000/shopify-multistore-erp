import 'server-only';

import type { AnalyticsDashboard, AnalyticsQuery } from '@erp/contracts';
import { getServerHttp } from '@/lib/http/server';

/** Panel de Informes y estadísticas leído de Shopify (ShopifyQL); la API lo guarda unos minutos. */
export async function getAnalytics(tenant: string, query: AnalyticsQuery): Promise<AnalyticsDashboard> {
  const params: Record<string, string> = { range: query.range };
  if (query.shop) params.shop = query.shop;
  return (await getServerHttp()).get<AnalyticsDashboard>(`/tenants/${encodeURIComponent(tenant)}/analytics`, params);
}
