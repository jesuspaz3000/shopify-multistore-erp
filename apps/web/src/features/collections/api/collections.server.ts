import 'server-only';

import type { CollectionOption } from '@erp/contracts';
import { getServerHttp } from '@/lib/http/server';

/** Colecciones de la empresa (manuales y automáticas), por nombre. */
export async function getCollectionOptions(tenant: string): Promise<CollectionOption[]> {
  return (await getServerHttp()).get<CollectionOption[]>(`/tenants/${encodeURIComponent(tenant)}/collections`);
}
