import 'server-only';

import { type GrowthOverview, growthQuerySchema } from '@erp/contracts';
import Alert from '@mui/material/Alert';
import { notFound } from 'next/navigation';
import { can } from '@/features/tenant/permissions';
import { ApiError } from '@/lib/http/errors';
import { getMe } from '@/lib/session';
import { firstParam, type SearchParams } from '@/lib/table-query';
import { getGrowth } from './api/growth.server';

/** Permiso, periodo y modelo de la URL, y los datos; si no se puede, el aviso a mostrar en su lugar. */
export async function loadGrowth(tenant: string, shop: string, search: SearchParams): Promise<{ data: GrowthOverview } | { alert: React.ReactNode }> {
  const me = await getMe();
  const membership = me?.memberships.find((m) => m.slug === tenant);
  if (!membership) notFound();
  if (!can(membership, 'marketing:read')) return { alert: <Alert severity="info">Tu rol no permite ver el marketing.</Alert> };
  const query = growthQuerySchema.parse({ shop: shop === 'all' ? undefined : shop, range: firstParam(search, 'range'), model: firstParam(search, 'model') });
  try {
    return { data: await getGrowth(tenant, query) };
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    if (error instanceof ApiError) return { alert: <Alert severity="error">No se pudo leer el rendimiento de marketing: {error.message}</Alert> };
    throw error;
  }
}
