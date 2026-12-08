import type { ProductBulkInput, ProductBulkResponse, ProductInput, ProductResponse, RetryProductPushResponse, ShopifyProductPullResponse } from '@erp/contracts';
import { http } from '@/lib/http';

// Mutaciones del catálogo (Client Components).
const base = (tenant: string) => `/tenants/${encodeURIComponent(tenant)}/products`;

export const createProduct = (tenant: string, input: ProductInput) => http.post<ProductResponse>(base(tenant), input);

export const updateProduct = (tenant: string, productId: number, input: ProductInput) =>
  http.put<ProductResponse>(`${base(tenant)}/${productId}`, input);

export const deleteProduct = (tenant: string, productId: number) => http.delete<void>(`${base(tenant)}/${productId}`);

export const bulkProducts = (tenant: string, input: ProductBulkInput) => http.post<ProductBulkResponse>(`${base(tenant)}/bulk`, input);

/** Vuelve a enviar el producto a las tiendas Shopify donde está. */
export const retryProductPush = (tenant: string, productId: number) =>
  http.post<RetryProductPushResponse>(`${base(tenant)}/${productId}/shopify-push`);

/** Trae el producto desde una tienda (reemplaza sus datos en el ERP por los de Shopify). */
export const pullProductFromShopify = (tenant: string, shopId: number, productId: number) =>
  http.post<ShopifyProductPullResponse>(`/tenants/${encodeURIComponent(tenant)}/shops/${shopId}/shopify/products/${productId}/pull`, undefined, {
    timeout: 120_000,
  });
