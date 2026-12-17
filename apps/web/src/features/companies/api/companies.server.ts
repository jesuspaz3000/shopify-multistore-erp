import 'server-only';

import type { CompaniesQuery, CompanyListItem, CompanyResponse, Paginated } from '@erp/contracts';
import { ApiError } from '@/lib/http/errors';
import { getServerHttp } from '@/lib/http/server';
import { toApiParams } from '@/lib/table-query';

const base = (tenant: string) => `/tenants/${encodeURIComponent(tenant)}/companies`;

export async function getCompaniesPage(tenant: string, query: CompaniesQuery): Promise<Paginated<CompanyListItem>> {
  return (await getServerHttp()).get<Paginated<CompanyListItem>>(base(tenant), toApiParams(query));
}

/** null si no existe (o es de otra empresa). */
export async function getCompany(tenant: string, companyId: string): Promise<CompanyResponse | null> {
  if (!/^\d+$/.test(companyId)) return null;
  try {
    return await (await getServerHttp()).get<CompanyResponse>(`${base(tenant)}/${companyId}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}
