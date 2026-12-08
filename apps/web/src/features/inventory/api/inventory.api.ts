import type { AdjustInventoryInput, AdjustInventoryResponse, RetryShopifyPushesResponse } from '@erp/contracts';
import { http } from '@/lib/http';

const base = (tenant: string) => `/tenants/${encodeURIComponent(tenant)}/inventory`;

export const adjustInventory = (tenant: string, input: AdjustInventoryInput) =>
  http.post<AdjustInventoryResponse>(`${base(tenant)}/adjustments`, input);

/** Vuelve a enviar a Shopify los cambios de stock que fallaron. */
export const retryShopifyPushes = (tenant: string) => http.post<RetryShopifyPushesResponse>(`${base(tenant)}/shopify-pushes/retry`);
