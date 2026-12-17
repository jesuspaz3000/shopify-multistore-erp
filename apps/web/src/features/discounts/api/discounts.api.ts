import type {
  DiscountBulkInput,
  DiscountBulkResult,
  DiscountCreateInput,
  DiscountLookupItem,
  DiscountLookupKind,
  DiscountResponse,
  DiscountUpdateInput,
} from '@erp/contracts';
import { http } from '@/lib/http';

// Descuentos (Client Components): se guardan directamente en Shopify. Después de cada cambio, router.refresh().
const base = (tenant: string) => `/tenants/${encodeURIComponent(tenant)}/discounts`;

export const createDiscount = (tenant: string, input: DiscountCreateInput) => http.post<DiscountResponse>(base(tenant), input);

export const updateDiscount = (tenant: string, id: string, input: DiscountUpdateInput) => http.put<DiscountResponse>(`${base(tenant)}/${id}`, input);

export const bulkDiscounts = (tenant: string, input: DiscountBulkInput) => http.post<DiscountBulkResult>(`${base(tenant)}/bulk`, input);

/** Productos, colecciones, clientes o segmentos de la tienda (para elegir en el formulario). */
export const lookupDiscountTargets = (tenant: string, shopId: number, kind: DiscountLookupKind, q: string) =>
  http.get<DiscountLookupItem[]>(`${base(tenant)}/lookup`, { shopId, kind, q });
