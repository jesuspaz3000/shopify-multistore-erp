import type { CompanyCreateInput, CompanyLocationSaveInput, CompanyResponse, CompanyUpdateInput, CustomerListItem, Paginated } from '@erp/contracts';
import { http } from '@/lib/http';

// Mutaciones de empresas (Client Components). Después de cada una, refrescar la ruta con router.refresh().
const base = (tenant: string) => `/tenants/${encodeURIComponent(tenant)}/companies`;

export const createCompany = (tenant: string, input: CompanyCreateInput) => http.post<CompanyResponse>(base(tenant), input);

export const updateCompany = (tenant: string, id: number, input: CompanyUpdateInput) => http.put<CompanyResponse>(`${base(tenant)}/${id}`, input);

export const deleteCompanies = (tenant: string, ids: number[]) => http.post<{ affected: number }>(`${base(tenant)}/bulk-delete`, { ids });

export const retryCompanyPush = (tenant: string, id: number) => http.post<{ queued: number }>(`${base(tenant)}/${id}/shopify-retry`);

export const createLocation = (tenant: string, id: number, input: CompanyLocationSaveInput) => http.post<CompanyResponse>(`${base(tenant)}/${id}/locations`, input);

export const updateLocation = (tenant: string, id: number, locationId: number, input: CompanyLocationSaveInput) =>
  http.put<CompanyResponse>(`${base(tenant)}/${id}/locations/${locationId}`, input);

export const deleteLocation = (tenant: string, id: number, locationId: number, version: number) =>
  http.delete<CompanyResponse>(`${base(tenant)}/${id}/locations/${locationId}?version=${version}`);

/** Clientes para elegir como contactos (de la tienda de la empresa; sin tienda, cualquiera). */
export async function searchCustomers(tenant: string, q: string, shopId: number | null): Promise<CustomerListItem[]> {
  const page = await http.get<Paginated<CustomerListItem>>(`/tenants/${encodeURIComponent(tenant)}/customers`, { q: q || undefined, pageSize: 50 });
  return shopId ? page.items.filter((c) => c.shop?.id === shopId) : page.items;
}
