import type {
  CollectionInput,
  CollectionPreviewInput,
  CollectionProduct,
  CollectionResponse,
  Paginated,
  ProductBulkResponse,
  ProductListItem,
  RetryProductPushResponse,
} from '@erp/contracts';
import { http } from '@/lib/http';

const tenantBase = (tenant: string) => `/tenants/${encodeURIComponent(tenant)}`;
const base = (tenant: string) => `${tenantBase(tenant)}/collections`;

/** Con solo `title` crea una manual vacía (desde la ficha del producto). */
export const createCollection = (tenant: string, input: CollectionInput) => http.post<CollectionResponse>(base(tenant), input);

export const updateCollection = (tenant: string, id: number, input: CollectionInput) => http.put<CollectionResponse>(`${base(tenant)}/${id}`, input);

export const deleteCollections = (tenant: string, ids: number[]) => http.post<ProductBulkResponse>(`${base(tenant)}/bulk-delete`, { ids });

/** Productos que entrarían con esas condiciones y elegidos (sin guardar). */
export const previewCollection = (tenant: string, input: CollectionPreviewInput) => http.post<Paginated<CollectionProduct>>(`${base(tenant)}/preview`, input);

/** Productos guardados de la colección. */
export const listCollectionProducts = (tenant: string, id: number, params: { page: number; pageSize: number }) =>
  http.get<Paginated<CollectionProduct>>(`${base(tenant)}/${id}/products`, params);

/** Vuelve a enviar la colección a sus tiendas Shopify. */
export const retryCollectionPush = (tenant: string, id: number) => http.post<RetryProductPushResponse>(`${base(tenant)}/${id}/shopify-push`);

/** Catálogo para elegir productos (`shop`: solo los de esa tienda). */
export const searchProducts = (tenant: string, params: { q?: string; shop?: string; page: number; pageSize: number }) =>
  http.get<Paginated<ProductListItem>>(`${tenantBase(tenant)}/products`, params);
