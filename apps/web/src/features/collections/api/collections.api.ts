import type { CollectionCreateInput, CollectionOption } from '@erp/contracts';
import { http } from '@/lib/http';

/** Crea una colección manual (desde la ficha del producto). */
export const createCollection = (tenant: string, input: CollectionCreateInput) =>
  http.post<CollectionOption>(`/tenants/${encodeURIComponent(tenant)}/collections`, input);
