import 'server-only';

import type { CollectionListItem, CollectionOption, CollectionResponse, CollectionsQuery, Paginated } from '@erp/contracts';
import { ApiError } from '@/lib/http/errors';
import { getServerHttp } from '@/lib/http/server';
import { toApiParams } from '@/lib/table-query';

const base = (tenant: string) => `/tenants/${encodeURIComponent(tenant)}/collections`;

/** Todas las colecciones (id, nombre, tipo) para el selector del producto. */
export async function getCollectionOptions(tenant: string): Promise<CollectionOption[]> {
  return (await getServerHttp()).get<CollectionOption[]>(`${base(tenant)}/options`);
}

/** Una página de la lista (?page, ?pageSize, ?q, ?type, ?shop). */
export async function getCollectionsPage(tenant: string, query: CollectionsQuery): Promise<Paginated<CollectionListItem>> {
  return (await getServerHttp()).get<Paginated<CollectionListItem>>(base(tenant), toApiParams(query));
}

/** Colección con sus condiciones y tiendas; null si no existe (o es de otra empresa). */
export async function getCollection(tenant: string, collectionId: string): Promise<CollectionResponse | null> {
  if (!/^\d+$/.test(collectionId)) return null;
  try {
    return await (await getServerHttp()).get<CollectionResponse>(`${base(tenant)}/${collectionId}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}
