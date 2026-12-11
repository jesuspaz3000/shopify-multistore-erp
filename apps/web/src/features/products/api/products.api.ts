import type { ProductBulkInput, ProductExportInput, ProductBulkResponse, ProductInput, ProductResponse, RetryProductPushResponse, ShopifyProductPullResponse } from '@erp/contracts';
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

/** Exporta productos a CSV (formato de Shopify) y lo descarga en el navegador. */
export async function exportProducts(tenant: string, input: ProductExportInput): Promise<void> {
  // Catálogos grandes: el archivo se arma por lotes en la API, puede tardar.
  const { blob, filename } = await http.download(`${base(tenant)}/export`, input, { timeout: 300_000 });
  const url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement('a'), { href: url, download: filename ?? 'productos.csv' });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000); // tras iniciar la descarga
}
