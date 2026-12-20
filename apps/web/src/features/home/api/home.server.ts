import 'server-only';

import type { AnalyticsQuery, AnalyticsSummary, HomeOverview } from '@erp/contracts';
import { cache } from 'react';
import { getServerHttp } from '@/lib/http/server';

const base = (tenant: string) => `/tenants/${encodeURIComponent(tenant)}`;

// cache(): varias secciones de la página usan los mismos datos y se piden una sola vez por visita.

/** Pendientes y números del negocio (ERP y conteos de pedidos en Shopify). */
export const getHomeOverview = cache(async (tenant: string, shop: string | undefined): Promise<HomeOverview> => {
  return (await getServerHttp()).get<HomeOverview>(`${base(tenant)}/home`, shop ? { shop } : undefined);
});

/** Ventas, pedidos, sesiones, conversión y más vendidos del periodo (ShopifyQL; la API lo guarda unos minutos). */
export const getAnalyticsSummary = cache(async (tenant: string, shop: string | undefined, range: AnalyticsQuery['range']): Promise<AnalyticsSummary> => {
  const params: Record<string, string> = { range };
  if (shop) params.shop = shop;
  return (await getServerHttp()).get<AnalyticsSummary>(`${base(tenant)}/analytics/summary`, params);
});
