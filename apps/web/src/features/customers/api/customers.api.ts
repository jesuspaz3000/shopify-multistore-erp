import type { CustomerInput, CustomerResponse, ProductBulkResponse, RetryProductPushResponse } from '@erp/contracts';
import { http } from '@/lib/http';

// Mutaciones de clientes (Client Components). Después de cada una, refrescar la ruta con router.refresh().
const base = (tenant: string) => `/tenants/${encodeURIComponent(tenant)}/customers`;

export const createCustomer = (tenant: string, input: CustomerInput) => http.post<CustomerResponse>(base(tenant), input);

export const updateCustomer = (tenant: string, id: number, input: CustomerInput) => http.put<CustomerResponse>(`${base(tenant)}/${id}`, input);

export const deleteCustomers = (tenant: string, ids: number[]) => http.post<ProductBulkResponse>(`${base(tenant)}/bulk-delete`, { ids });

/** Vuelve a enviar el cliente a su tienda Shopify. */
export const retryCustomerPush = (tenant: string, id: number) => http.post<RetryProductPushResponse>(`${base(tenant)}/${id}/shopify-push`);
