import 'server-only';

import type { ExplorationDetail, ReportListItem, ReportResult, ReportRunQuery } from '@erp/contracts';
import { getServerHttp } from '@/lib/http/server';

const base = (tenant: string) => `/tenants/${encodeURIComponent(tenant)}/reports`;

export async function getReports(tenant: string): Promise<ReportListItem[]> {
  return (await getServerHttp()).get<ReportListItem[]>(base(tenant));
}

/** Ejecuta el informe en Shopify (y queda como "Última consulta" del usuario). */
export async function runReport(tenant: string, key: string, query: ReportRunQuery): Promise<ReportResult> {
  const params: Record<string, string> = { range: query.range, compare: String(query.compare) };
  if (query.shop) params.shop = query.shop;
  return (await getServerHttp()).get<ReportResult>(`${base(tenant)}/${encodeURIComponent(key)}/run`, params);
}

/** Exploración guardada (para editarla aunque su consulta falle). */
export async function getExploration(tenant: string, key: string): Promise<ExplorationDetail> {
  return (await getServerHttp()).get<ExplorationDetail>(`${base(tenant)}/explorations/${encodeURIComponent(key)}`);
}
