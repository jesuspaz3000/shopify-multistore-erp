import type { LiveView } from '@erp/contracts';
import { http } from '@/lib/http';

/** Vista en tiempo real (Client Components): se vuelve a pedir cada cierto tiempo. */
export const getLiveView = (tenant: string, shop: string | undefined) =>
  http.get<LiveView>(`/tenants/${encodeURIComponent(tenant)}/analytics/live`, shop ? { shop } : undefined);
