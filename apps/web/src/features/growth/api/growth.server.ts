import 'server-only';

import type { GrowthOverview, GrowthQuery } from '@erp/contracts';
import { getServerHttp } from '@/lib/http/server';

/** Rendimiento de marketing leído de Shopify (ShopifyQL); la API lo guarda unos minutos. */
export async function getGrowth(tenant: string, query: GrowthQuery): Promise<GrowthOverview> {
  const params: Record<string, string> = { range: query.range, model: query.model };
  if (query.shop) params.shop = query.shop;
  return (await getServerHttp()).get<GrowthOverview>(`/tenants/${encodeURIComponent(tenant)}/growth`, params);
}
