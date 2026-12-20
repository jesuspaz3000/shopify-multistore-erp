import 'server-only';

import type { SyncOverview } from '@erp/contracts';
import { getServerHttp } from '@/lib/http/server';

export async function getSyncOverview(tenant: string, shop: string | undefined): Promise<SyncOverview> {
  return (await getServerHttp()).get<SyncOverview>(`/tenants/${encodeURIComponent(tenant)}/sync`, shop ? { shop } : undefined);
}
