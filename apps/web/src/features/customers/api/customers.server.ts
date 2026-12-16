import 'server-only';

import type { CustomerListItem, CustomerResponse, CustomersQuery, Paginated } from '@erp/contracts';
import { ApiError } from '@/lib/http/errors';
import { getServerHttp } from '@/lib/http/server';
import { toApiParams } from '@/lib/table-query';

const base = (tenant: string) => `/tenants/${encodeURIComponent(tenant)}/customers`;

/** Una página de la lista (?page, ?pageSize, ?q, ?shop). */
export async function getCustomersPage(tenant: string, query: CustomersQuery): Promise<Paginated<CustomerListItem>> {
  return (await getServerHttp()).get<Paginated<CustomerListItem>>(base(tenant), toApiParams(query));
}

/** Cliente con sus direcciones; null si no existe (o es de otra empresa). */
export async function getCustomer(tenant: string, customerId: string): Promise<CustomerResponse | null> {
  if (!/^\d+$/.test(customerId)) return null;
  try {
    return await (await getServerHttp()).get<CustomerResponse>(`${base(tenant)}/${customerId}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}
